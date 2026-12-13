import type { Sql } from './db/db.ts';
import { Accounts, type Account } from './auth/accounts.ts';
import { Capsules } from './capsules.ts';
import { Connections } from './connections.ts';
import { Directory } from './directory.ts';
import { McpTokens } from './mcp/tokens.ts';
import { Moods } from './moods.ts';
import type { Llm } from './generation/llm.ts';
import { Generation } from './generation/service.ts';
import { CoreProfiles } from './profiles.ts';

export interface CoreOptions {
  users: string;
  now?: () => Date;
  llm: Llm;
  budgetTokens?: number;
  profileDebounceMs?: number;
}

// Everything the web UI and the MCP tools share. Neither front door holds logic the other lacks.
export function createCore(sql: Sql, options: CoreOptions) {
  const directory = new Directory(sql);
  const connections = new Connections(sql, directory);
  const tokens = new McpTokens(sql);
  const now = options.now ?? (() => new Date());
  const moods = new Moods(sql, now);
  const accounts = new Accounts(sql, options.users, async (account: Account) => {
    await moods.createDefault(account.id);
  });
  let profiles: CoreProfiles;
  const capsules = new Capsules(sql, directory, connections, async (accountId) => {
    await sql`update accounts set capsules_changed_at = clock_timestamp() where id = ${accountId}`;
    profiles.schedule(accountId);
  });
  profiles = new CoreProfiles({ sql, llm: options.llm, capsules, debounceMs: options.profileDebounceMs ?? 5_000 });
  const generation = new Generation({
    sql, llm: options.llm, capsules, moods, directory, connections, profiles, now, budgetTokens: options.budgetTokens ?? 30_000,
  });
  moods.onSaved(async (accountId, moodId) => void generation.trigger(accountId, moodId));
  moods.onBecameCurrent((accountId, moodId) => generation.whenBecameCurrent(accountId, moodId));
  return { sql, now, accounts, directory, connections, tokens, capsules, moods, profiles, generation };
}

export type Core = ReturnType<typeof createCore>;
