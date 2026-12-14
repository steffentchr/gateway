import { z } from 'zod';
import type { Capsules } from './capsules.ts';
import { Debounced } from './debounced.ts';
import type { Sql } from './db/db.ts';
import type { Llm } from './generation/llm.ts';
import { askJson } from './generation/reply.ts';

export interface CoreProfile {
  generated: string;
  edits: string;
  generatedAt: Date | null;
}

const SYSTEM = `You write the user's core profile for Gateway: who they are across all their social platforms.
From their capsules, write 3-6 plain sentences on their identity, work, interests and communities. Stick to what the data shows.
Reply with one JSON object and nothing else: {"profile": string}`;

const CHAR_BUDGET = 24_000;

// The LLM rewrites the core profile after capsules change. Pushes come in bursts, so a
// refresh waits for the burst to settle and runs once.
export class CoreProfiles {
  private readonly sql: Sql;
  private readonly llm: Llm;
  private readonly capsules: Capsules;
  private readonly debounced: Debounced;

  constructor(deps: { sql: Sql; llm: Llm; capsules: Capsules; debounceMs: number }) {
    this.sql = deps.sql;
    this.llm = deps.llm;
    this.capsules = deps.capsules;
    this.debounced = new Debounced((accountId) => this.refresh(accountId), deps.debounceMs, 'core profile');
  }

  async get(accountId: number): Promise<CoreProfile> {
    const [row] = await this.sql<CoreProfile[]>`select generated, edits, generated_at from core_profiles where account_id = ${accountId}`;
    return row ?? { generated: '', edits: '', generatedAt: null };
  }

  async edit(accountId: number, edits: string) {
    await this.sql`
      insert into core_profiles (account_id, edits) values (${accountId}, ${edits.trim()})
      on conflict (account_id) do update set edits = excluded.edits`;
  }

  schedule(accountId: number) {
    this.debounced.schedule(accountId);
  }


  async idle() {
    await this.debounced.idle();
  }


  private async refresh(accountId: number) {
    const capsules = await this.capsules.all(accountId);
    if (!capsules.length) return;
    const lines = capsules.flatMap((c) => [
      `## ${c.platform}${c.identity ? `: ${c.identity.display_name} (${c.identity.username})${c.identity.bio ? `, bio: ${c.identity.bio}` : ''}` : ''}`,
      ...(c.groups ?? []).map((g) => `group: ${g.name}`),
      ...(c.events ?? []).map((e) => `event: ${e.name}`),
      ...(c.contacts ? [`contacts: ${c.contacts.length}`] : []),
      ...(c.posts ?? [])
        .slice()
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((p) => `my post: ${(p.text ?? '').replace(/\s+/g, ' ').slice(0, 300)}`),
    ]);
    let budget = CHAR_BUDGET;
    const fitted = lines.filter((l) => (budget -= l.length + 1) > 0);
    const reply = await askJson(this.llm, { system: SYSTEM, user: fitted.join('\n') }, z.object({ profile: z.string() }));
    if ('error' in reply) throw new Error(`invalid core profile reply: ${reply.error}`);
    const profile = reply.value.profile;
    await this.sql`
      insert into core_profiles (account_id, generated, generated_at) values (${accountId}, ${profile.trim()}, now())
      on conflict (account_id) do update set generated = excluded.generated, generated_at = excluded.generated_at`;
  }
}
