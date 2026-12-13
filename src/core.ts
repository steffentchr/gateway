import type { Sql } from './db/db.ts';
import { Accounts, type Account } from './auth/accounts.ts';
import { Capsules } from './capsules.ts';
import { Connections } from './connections.ts';
import { Directory } from './directory.ts';
import { McpTokens } from './mcp/tokens.ts';
import { Moods } from './moods.ts';

export interface CoreOptions {
  users: string;
  now?: () => Date;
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
  const capsules = new Capsules(sql, directory, connections, async (accountId) => {
    await sql`update accounts set capsules_changed_at = clock_timestamp() where id = ${accountId}`;
  });
  return { sql, now, accounts, directory, connections, tokens, capsules, moods };
}

export type Core = ReturnType<typeof createCore>;
