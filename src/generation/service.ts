import type { Capsules } from '../capsules.ts';
import type { Sql } from '../db/db.ts';
import { GatewayError } from '../errors.ts';
import type { Mood, Moods } from '../moods.ts';
import { generate, ref, type Signal } from './engine.ts';
import type { Llm } from './llm.ts';

export interface PostRef {
  platform_id: string;
  native_id: string;
}

export interface Results {
  mood: Mood;
  generatedAt: Date | null;
  stale: boolean;
  running: boolean;
  lastError: string | null;
  signals: Signal[];
}

export class Generation {
  private readonly sql: Sql;
  private readonly llm: Llm;
  private readonly capsules: Capsules;
  private readonly moods: Moods;
  private readonly now: () => Date;
  private readonly budgetTokens: number;
  // One run at a time per mood; a new request waits for the one in flight.
  private readonly runs = new Map<number, Promise<void>>();

  constructor(deps: { sql: Sql; llm: Llm; capsules: Capsules; moods: Moods; now: () => Date; budgetTokens: number }) {
    this.sql = deps.sql;
    this.llm = deps.llm;
    this.capsules = deps.capsules;
    this.moods = deps.moods;
    this.now = deps.now;
    this.budgetTokens = deps.budgetTokens;
  }

  // Starts a run in the background and returns a promise for it.
  trigger(accountId: number, moodId: number): Promise<void> {
    const previous = this.runs.get(moodId) ?? Promise.resolve();
    const run = previous.then(() => this.run(accountId, moodId));
    const tracked = run.finally(() => {
      if (this.runs.get(moodId) === tracked) this.runs.delete(moodId);
    });
    this.runs.set(moodId, tracked);
    return tracked;
  }

  async refresh(accountId: number, moodId?: number, wait = false) {
    const mood = moodId === undefined ? await this.moods.current(accountId) : await this.moods.get(accountId, moodId);
    const run = this.trigger(accountId, mood.id);
    if (wait) await run;
    return mood.id;
  }

  // A mood that becomes current only runs if its capsules changed since its last successful run.
  async whenBecameCurrent(accountId: number, moodId: number) {
    const [row] = await this.sql`
      select a.capsules_changed_at, (select capsules_as_of from result_sets where mood_id = ${moodId} and status = 'ok' order by id desc limit 1) as as_of
      from accounts a where a.id = ${accountId}`;
    if (row.capsulesChangedAt && (!row.asOf || row.capsulesChangedAt > row.asOf)) void this.trigger(accountId, moodId);
  }

  async idle() {
    while (this.runs.size) await Promise.allSettled([...this.runs.values()]);
  }

  async results(accountId: number, moodId?: number): Promise<Results> {
    const mood = moodId === undefined ? await this.moods.current(accountId) : await this.moods.get(accountId, moodId);
    const [ok] = await this.sql`
      select signals, capsules_as_of, finished_at from result_sets where mood_id = ${mood.id} and status = 'ok' order by id desc limit 1`;
    const [latest] = await this.sql`select status, error from result_sets where mood_id = ${mood.id} order by id desc limit 1`;
    const [account] = await this.sql`select capsules_changed_at from accounts where id = ${accountId}`;
    const done = await this.done(accountId);
    const signals = ((ok?.signals ?? []) as Signal[])
      .map((s) => ({ ...s, posts: s.posts.filter((p) => !done.has(ref(p.platform_id, p.native_id))) }))
      .filter((s) => s.posts.length);
    return {
      mood: { id: mood.id, name: mood.name, prompt: mood.prompt, windows: mood.windows },
      generatedAt: ok?.finishedAt ?? null,
      stale: Boolean(account.capsulesChangedAt && (!ok || !ok.capsulesAsOf || account.capsulesChangedAt > ok.capsulesAsOf)),
      running: this.runs.has(mood.id),
      lastError: latest?.status === 'failed' ? latest.error : null,
      signals,
    };
  }

  async markDone(accountId: number, posts: PostRef[]) {
    if (!posts.length) return;
    const rows = posts.map((p) => ({ account_id: accountId, platform_id: p.platform_id, native_id: p.native_id }));
    await this.sql`insert into done_posts ${this.sql(rows)} on conflict do nothing`;
  }

  private async done(accountId: number) {
    const rows = await this.sql`select platform_id, native_id from done_posts where account_id = ${accountId}`;
    return new Set(rows.map((r) => ref(r.platformId, r.nativeId)));
  }

  private async run(accountId: number, moodId: number) {
    const startedAt = this.now();
    let mood: Mood;
    try {
      mood = await this.moods.get(accountId, moodId);
    } catch {
      return;
    }
    const [account] = await this.sql`select capsules_changed_at from accounts where id = ${accountId}`;
    const capsules = await this.capsules.all(accountId);
    if (!capsules.length) return;

    try {
      const result = await generate(
        { mood, capsules, done: await this.done(accountId), budgetTokens: this.budgetTokens },
        this.llm,
      );
      await this.sql`
        insert into result_sets (account_id, mood_id, status, signals, capsules_as_of, started_at)
        values (${accountId}, ${moodId}, 'ok', ${this.sql.json(result.signals as any)}, ${account.capsulesChangedAt}, ${startedAt})`;
    } catch (err) {
      const message = err instanceof GatewayError ? err.message : `Generation failed: ${(err as Error).message}`;
      if (!(err instanceof GatewayError)) console.error('generation', err);
      await this.sql`
        insert into result_sets (account_id, mood_id, status, error, capsules_as_of, started_at)
        values (${accountId}, ${moodId}, 'failed', ${message}, ${account.capsulesChangedAt}, ${startedAt})`;
    }
  }
}
