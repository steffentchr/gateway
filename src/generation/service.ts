import type { Capsules } from '../capsules.ts';
import type { Connections } from '../connections.ts';
import type { Directory, Platform } from '../directory.ts';
import type { CoreProfiles } from '../core-profiles.ts';
import type { Nudges } from '../agent/nudges.ts';
import type { Wishes } from '../agent/wishes.ts';
import type { People } from '../people/people.ts';
import type { Sql } from '../db/db.ts';
import { GatewayError } from '../errors.ts';
import type { Mood, Moods } from '../moods.ts';
import { keptApart, postRef } from '../refs.ts';
import { generate, type PlatformBrief, type Recommendation, type Signal } from './engine.ts';
import { applyRules } from './rules.ts';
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

export class Generation {
  private readonly sql: Sql;
  private readonly llm: Llm;
  private readonly capsules: Capsules;
  private readonly moods: Moods;
  private readonly directory: Directory;
  private readonly connections: Connections;
  private readonly coreProfiles: CoreProfiles;
  private readonly people: People;
  private readonly nudges: Nudges;
  private readonly wishes: Wishes;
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
    people: People;
    nudges: Nudges;
    wishes: Wishes;
    now: () => Date;
    budgetTokens: number;
  }) {
    this.directory = deps.directory;
    this.connections = deps.connections;
    this.coreProfiles = deps.coreProfiles;
    this.people = deps.people;
    this.nudges = deps.nudges;
    this.wishes = deps.wishes;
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
    const rules = await this.people.rules(accountId);
    const generated = ((ok?.signals ?? []) as Signal[])
      .map((s) => ({ ...s, posts: s.posts.filter((p) => !done.has(postRef(p.platform_id, p.native_id))) }))
      .filter((s) => s.posts.length);
    const dismissed = await this.dismissed(mood.id);
    const signals = applyRules(generated, {
      capsules: await this.capsules.all(accountId),
      done,
      neverMiss: rules.neverMiss,
      closeFriends: rules.closeFriends,
      prioritiseCloseFriends: mood.prioritiseCloseFriends,
    });
    const apart = keptApart(await this.people.splits(accountId));
    const personByRef = new Map((await this.people.list(accountId)).flatMap((p) => p.contacts.map((c) => [c.ref, p.id] as const)));
    const recommendations = ((ok?.recommendations ?? []) as Recommendation[])
      .filter((r) => !dismissed.has(r.id) && !(r.ref && r.matched_from && apart.has(`${r.ref}|${r.matched_from.ref}`)))
      .map((r) => (r.ref && personByRef.has(r.ref) ? { ...r, person_id: personByRef.get(r.ref) } : r));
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

  private async dismissed(moodId: number) {
    return new Set((await this.sql`select recommendation_id from dismissals where mood_id = ${moodId}`).map((r) => r.recommendationId as string));
  }

  async markDone(accountId: number, posts: PostRef[]) {
    if (!posts.length) return;
    const rows = posts.map((p) => ({ account_id: accountId, platform_id: p.platform_id, native_id: p.native_id }));
    await this.sql`insert into done_posts ${this.sql(rows)} on conflict do nothing`;
  }

  private async done(accountId: number) {
    const rows = await this.sql`select platform_id, native_id from done_posts where account_id = ${accountId}`;
    return new Set(rows.map((r) => postRef(r.platformId, r.nativeId)));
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
          splits: await this.people.splits(accountId),
          prioritiseCloseFriends: mood.prioritiseCloseFriends,
          closeFriends: (await this.people.rules(accountId)).closeFriends,
          agent: { wishes: await this.wishes.active(accountId), ...(await this.nudges.forGeneration(accountId)) },
        },
        this.llm,
      );
      await this.sql`
        insert into result_sets (account_id, mood_id, status, summary, signals, recommendations, capsules_as_of, started_at)
        values (${accountId}, ${moodId}, 'ok', ${result.summary}, ${this.sql.json(result.signals as any)}, ${this.sql.json(result.recommendations as any)},
          ${account.capsulesChangedAt}, ${startedAt})`;
      await this.nudges.storeFromRun(accountId, moodId, result.nudges);
      await this.wishes.propose(accountId, result.wishes);
    } catch (err) {
      const message = err instanceof GatewayError ? err.message : `Generation failed: ${(err as Error).message}`;
      if (!(err instanceof GatewayError)) console.error('generation', err);
      await this.sql`
        insert into result_sets (account_id, mood_id, status, error, capsules_as_of, started_at)
        values (${accountId}, ${moodId}, 'failed', ${message}, ${account.capsulesChangedAt}, ${startedAt})`;
    }
  }
}
