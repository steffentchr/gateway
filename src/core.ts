import type { Sql } from './db/db.ts';
import { Accounts, type Account } from './auth/accounts.ts';
import type { Mailer } from './auth/mail.ts';
import { Capsules } from './capsules.ts';
import { Connections } from './connections.ts';
import { Directory } from './directory.ts';
import { McpTokens } from './mcp/tokens.ts';
import { Moods } from './moods.ts';
import type { Llm } from './generation/llm.ts';
import { Generation } from './generation/service.ts';
import { CoreProfiles } from './core-profiles.ts';
import { People } from './people/people.ts';
import { Nudges } from './agent/nudges.ts';
import { Wishes } from './agent/wishes.ts';

export interface CoreOptions {
  mailer: Mailer;
  now?: () => Date;
  llm: Llm;
  budgetTokens?: number;
  profileDebounceMs?: number;
}

// Everything the web UI and the MCP tools share. Neither front door holds logic the other lacks.
export function createCore(sql: Sql, options: CoreOptions) {
  const directory = new Directory(sql);
  const tokens = new McpTokens(sql);
  const now = options.now ?? (() => new Date());
  const moods = new Moods(sql, now);
  const accounts = new Accounts(sql, options.mailer, now, async (account: Account) => {
    await moods.createDefault(account.id);
  });
  let coreProfiles: CoreProfiles;
  let people: People;
  // What feeds the moods changed: a capsule was written or deleted, or a platform connected or disconnected.
  const capsulesChanged = async (accountId: number) => {
    await sql`update accounts set capsules_changed_at = clock_timestamp() where id = ${accountId}`;
    coreProfiles.schedule(accountId);
    people.schedule(accountId);
  };
  const connections = new Connections(sql, directory, capsulesChanged);
  const capsules = new Capsules(sql, directory, connections, capsulesChanged);
  coreProfiles = new CoreProfiles({ sql, llm: options.llm, capsules, debounceMs: options.profileDebounceMs ?? 5_000 });
  people = new People({ sql, llm: options.llm, capsules, debounceMs: options.profileDebounceMs ?? 5_000 });
  const nudges = new Nudges({ sql, llm: options.llm, capsules, now });
  const wishes = new Wishes(sql);
  const generation = new Generation({
    sql, llm: options.llm, capsules, moods, directory, connections, coreProfiles, people, nudges, wishes, now, budgetTokens: options.budgetTokens ?? 30_000,
  });
  moods.onSaved(async (accountId, moodId) => void generation.trigger(accountId, moodId));
  moods.onBecameCurrent((accountId, moodId) => generation.whenBecameCurrent(accountId, moodId));
  return { sql, now, accounts, directory, connections, tokens, capsules, moods, coreProfiles, people, nudges, wishes, generation };
}

export type Core = ReturnType<typeof createCore>;
