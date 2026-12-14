import { z } from 'zod';
import type { Capsules } from '../capsules.ts';
import type { Sql } from '../db/db.ts';
import { GatewayError, NotFoundError } from '../errors.ts';
import { nudgeFingerprint, type Nudge } from '../generation/engine.ts';
import type { Llm } from '../generation/llm.ts';
import { askJson } from '../generation/reply.ts';
import { contactRef } from '../refs.ts';

export interface StoredNudge {
  id: number;
  title: string;
  draft: string;
  reason: string;
  link: string | null;
  people: { ref: string; name: string }[];
  status: 'new' | 'seen' | 'done' | 'put_off';
  mood: string | null;
  createdAt: Date;
}

// How long a nudge the user put off stays away.
const PUT_OFF_DAYS = 7;
const DAY_MS = 86_400_000;

const HANDLE_SYSTEM = `You turn a signal into a nudge for Gateway: something the user can do themselves about a post, prepared for them.
Write a short title (what to do, like "Reply to Anna" or "Ask Jordi about the match") and a ready-to-send draft message in the user's voice and in the post's language.
Reply with one JSON object and nothing else: {"title": string, "draft": string}`;

// Nudges the agent prepared for the user to carry out. Gateway prepares; the user acts.
export class Nudges {
  private readonly sql: Sql;
  private readonly llm: Llm;
  private readonly capsules: Capsules;
  private readonly now: () => Date;

  constructor(deps: { sql: Sql; llm: Llm; capsules: Capsules; now: () => Date }) {
    this.sql = deps.sql;
    this.llm = deps.llm;
    this.capsules = deps.capsules;
    this.now = deps.now;
  }

  async openNudges(accountId: number): Promise<StoredNudge[]> {
    return this.sql<StoredNudge[]>`
      select n.id, n.title, n.draft, n.reason, n.link, n.people, n.status, m.name as mood, n.created_at
      from nudges n left join moods m on m.id = n.mood_id
      where n.account_id = ${accountId} and n.status in ('new', 'seen') order by n.created_at desc, n.id desc`;
  }

  async newCount(accountId: number): Promise<number> {
    const [{ n }] = await this.sql`select count(*)::int as n from nudges where account_id = ${accountId} and status = 'new'`;
    return n;
  }

  async markSeen(accountId: number) {
    await this.sql`update nudges set status = 'seen', status_at = ${this.now()} where account_id = ${accountId} and status = 'new'`;
  }

  async markDone(accountId: number, nudgeId: number) {
    await this.setStatus(accountId, nudgeId, 'done');
  }

  async putOff(accountId: number, nudgeId: number) {
    await this.setStatus(accountId, nudgeId, 'put_off');
  }

  async forGeneration(accountId: number) {
    const since = new Date(this.now().getTime() - PUT_OFF_DAYS * DAY_MS);
    const putOff = await this.sql`
      select fingerprint, title from nudges where account_id = ${accountId} and status = 'put_off' and status_at > ${since}`;
    return {
      openNudgeTitles: (await this.openNudges(accountId)).map((n) => n.title),
      putOffNudges: new Set(putOff.map((r) => r.fingerprint as string)),
      putOffTitles: putOff.map((r) => r.title as string),
    };
  }

  async storeFromRun(accountId: number, moodId: number, nudges: Nudge[]) {
    const open = new Set((await this.sql`select fingerprint from nudges where account_id = ${accountId} and status in ('new', 'seen')`).map((r) => r.fingerprint));
    for (const n of nudges) {
      if (open.has(n.fingerprint)) continue;
      await this.insert(accountId, moodId, n);
    }
  }

  async handle(accountId: number, postRefs: { platform_id: string; native_id: string }[]) {
    const capsules = await this.capsules.all(accountId);
    const found = postRefs
      .map((r) => {
        const capsule = capsules.find((c) => c.platform === r.platform_id);
        const post = [...(capsule?.feed ?? []), ...(capsule?.posts ?? [])].find((p) => p.native_id === r.native_id);
        return post && { platform: r.platform_id, post };
      })
      .filter((x) => x !== undefined);
    if (!found.length) throw new GatewayError("That signal's posts aren't in your capsules any more");
    const reply = await askJson(
      this.llm,
      {
        system: HANDLE_SYSTEM,
        user: found.map(({ platform, post }) => `${platform} · ${post.created_at} · ${post.author.display_name}: ${post.text ?? ''}`).join('\n'),
      },
      z.object({ title: z.string().min(1), draft: z.string().min(1) }),
    );
    if ('error' in reply) throw new GatewayError("The agent couldn't draft this one; try again");
    const people = found.map(({ platform, post }) => ({ ref: contactRef(platform, post.author.native_id), name: post.author.display_name }));
    const [{ moodId }] = await this.sql`select current_mood_id as mood_id from accounts where id = ${accountId}`;
    await this.insert(accountId, moodId, {
      fingerprint: nudgeFingerprint(reply.value.title, people.map((p) => p.ref)),
      title: reply.value.title,
      draft: reply.value.draft,
      reason: 'You asked the agent to handle this',
      link: found[0].post.url,
      people,
    });
  }

  private async insert(accountId: number, moodId: number | null, n: Nudge) {
    await this.sql`
      insert into nudges (account_id, mood_id, fingerprint, title, draft, reason, link, people, created_at)
      values (${accountId}, ${moodId}, ${n.fingerprint}, ${n.title}, ${n.draft}, ${n.reason}, ${n.link}, ${this.sql.json(n.people as any)}, ${this.now()})`;
  }

  private async setStatus(accountId: number, nudgeId: number, status: 'done' | 'put_off') {
    const rows = await this.sql`
      update nudges set status = ${status}, status_at = ${this.now()} where id = ${nudgeId} and account_id = ${accountId} returning 1`;
    if (!rows.length) throw new NotFoundError(`Unknown nudge: ${nudgeId}`);
  }
}
