import type { Capsules } from '../capsules.ts';
import type { Connections } from '../connections.ts';
import type { Directory, Platform } from '../directory.ts';
import type { CoreProfiles } from '../core-profiles.ts';
import type { Sql } from '../db/db.ts';
import { GatewayError } from '../errors.ts';
import type { Mood, Moods } from '../moods.ts';
import { generate, ref, type PlatformBrief, type Recommendation, type Signal } from './engine.ts';
import type { Llm } from './llm.ts';
import { rewriteMoodPrompt } from './rewrite.ts';

export interface PostRef {
  platform_id: string;
  native_id: string;
}

export interface Results {
  mood: Mood;
  summary: string | null;
  generatedAt: Date | null;
  stale: boolean;
  running: boolean;
  lastError: string | null;
  signals: Signal[];
  recommendations: Recommendation[];
}

function brief(p: Platform): PlatformBrief {
  return { id: p.id, name: p.name, url: p.url, country: p.country, categories: p.categories, audience: p.card?.audience ?? '' };
}

// Person refs look like "bluesky:person:abc"; a pair is stored in sorted order.
function mismatchPair(a: string, b: string): [string, string] {
  if (!/^[^:]+:person:.+/.test(a) || !/^[^:]+:person:.+/.test(b) || a === b) {
    throw new GatewayError('Give two different person ids, like "bluesky:person:abc"');
  }
  return a < b ? [a, b] : [b, a];
}

export class Generation {
  private readonly sql: Sql;
  private readonly llm: Llm;
  private readonly capsules: Capsules;
  private readonly moods: Moods;
  private readonly directory: Directory;
  private readonly connections: Connections;
  private readonly coreProfiles: CoreProfiles;
  private readonly now: () => Date;
  private readonly budgetTokens: number;
  // One run at a time per mood; a new request waits for the one in flight.
  private readonly runs = new Map<number, Promise<void>>();

  constructor(deps: {
    sql: Sql;
    llm: Llm;
    capsules: Capsules;
    moods: Moods;
    directory: Directory;
    connections: Connections;
    coreProfiles: CoreProfiles;
    now: () => Date;
    budgetTokens: number;
  }) {
    this.directory = deps.directory;
    this.connections = deps.connections;
    this.coreProfiles = deps.coreProfiles;
    this.sql = deps.sql;
    this.llm = deps.llm;
    this.capsules = deps.capsules;
    this.moods = deps.moods;
    this.now = deps.now;
    this.budgetTokens = deps.budgetTokens;
  }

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
      select summary, signals, recommendations, capsules_as_of, finished_at from result_sets where mood_id = ${mood.id} and status = 'ok' order by id desc limit 1`;
    const [latest] = await this.sql`select status, error from result_sets where mood_id = ${mood.id} order by id desc limit 1`;
    const [account] = await this.sql`select capsules_changed_at from accounts where id = ${accountId}`;
    const done = await this.done(accountId);
    const signals = ((ok?.signals ?? []) as Signal[])
      .map((s) => ({ ...s, posts: s.posts.filter((p) => !done.has(ref(p.platform_id, p.native_id))) }))
      .filter((s) => s.posts.length);
    const dismissed = await this.dismissed(mood.id);
    const mismatched = new Set((await this.mismatches(accountId)).map(([a, b]) => `${a}|${b}`));
    const recommendations = ((ok?.recommendations ?? []) as Recommendation[]).filter(
      (r) => !dismissed.has(r.id) && !(r.ref && r.matched_from && mismatched.has(mismatchPair(r.ref, r.matched_from.ref).join('|'))),
    );
    return {
      mood: { id: mood.id, name: mood.name, prompt: mood.prompt, windows: mood.windows, prioritiseCloseFriends: mood.prioritiseCloseFriends },
      summary: ok?.summary ?? null,
      generatedAt: ok?.finishedAt ?? null,
      stale: Boolean(account.capsulesChangedAt && (!ok || !ok.capsulesAsOf || account.capsulesChangedAt > ok.capsulesAsOf)),
      running: this.runs.has(mood.id),
      lastError: latest?.status === 'failed' ? latest.error : null,
      signals,
      recommendations,
    };
  }

  async rewritePrompt(accountId: number, change: string, moodId?: number) {
    const mood = moodId === undefined ? await this.moods.current(accountId) : await this.moods.get(accountId, moodId);
    return rewriteMoodPrompt(this.llm, mood, change);
  }

  async dismiss(accountId: number, recommendationId: string, moodId?: number) {
    const mood = moodId === undefined ? await this.moods.current(accountId) : await this.moods.get(accountId, moodId);
    await this.sql`insert into dismissals (mood_id, recommendation_id) values (${mood.id}, ${recommendationId}) on conflict do nothing`;
  }

  async flagMismatch(accountId: number, a: string, b: string) {
    const [first, second] = mismatchPair(a, b);
    await this.sql`insert into mismatches (account_id, person_a, person_b) values (${accountId}, ${first}, ${second}) on conflict do nothing`;
  }

  private async dismissed(moodId: number) {
    return new Set((await this.sql`select recommendation_id from dismissals where mood_id = ${moodId}`).map((r) => r.recommendationId as string));
  }

  private async mismatches(accountId: number): Promise<[string, string][]> {
    return (await this.sql`select person_a, person_b from mismatches where account_id = ${accountId}`).map((r) => [r.personA, r.personB]);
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
      const connected = new Set((await this.connections.list(accountId)).map((c) => c.platformId));
      const { platforms: all } = await this.directory.list({ includeHidden: true, limit: 10_000 });
      const coreProfile = await this.coreProfiles.get(accountId);
      const result = await generate(
        {
          mood,
          capsules,
          done: await this.done(accountId),
          budgetTokens: this.budgetTokens,
          platforms: all.filter((p) => !p.hidden && !connected.has(p.id)).map(brief),
          allPlatforms: all.map(brief),
          coreProfile: coreProfile.generated || coreProfile.edits ? coreProfile : null,
          dismissed: await this.dismissed(moodId),
          mismatches: await this.mismatches(accountId),
          prioritiseCloseFriends: mood.prioritiseCloseFriends,
        },
        this.llm,
      );
      await this.sql`
        insert into result_sets (account_id, mood_id, status, summary, signals, recommendations, capsules_as_of, started_at)
        values (${accountId}, ${moodId}, 'ok', ${result.summary}, ${this.sql.json(result.signals as any)}, ${this.sql.json(result.recommendations as any)},
          ${account.capsulesChangedAt}, ${startedAt})`;
    } catch (err) {
      const message = err instanceof GatewayError ? err.message : `Generation failed: ${(err as Error).message}`;
      if (!(err instanceof GatewayError)) console.error('generation', err);
      await this.sql`
        insert into result_sets (account_id, mood_id, status, error, capsules_as_of, started_at)
        values (${accountId}, ${moodId}, 'failed', ${message}, ${account.capsulesChangedAt}, ${startedAt})`;
    }
  }
}
