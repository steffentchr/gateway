import { createHash, randomBytes } from 'node:crypto';
import type { Sql } from '../db/db.ts';

export interface McpToken {
  id: number;
  name: string;
  createdAt: Date;
  revokedAt: Date | null;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

export class McpTokens {
  private readonly sql: Sql;

  constructor(sql: Sql) {
    this.sql = sql;
  }

  // The token itself is returned once and only its hash is stored.
  async create(accountId: number, name: string): Promise<{ token: string; id: number }> {
    const token = `gw_${randomBytes(24).toString('base64url')}`;
    const [{ id }] = await this.sql`
      insert into mcp_tokens (account_id, name, token_hash) values (${accountId}, ${name || 'MCP client'}, ${hash(token)})
      returning id`;
    return { token, id };
  }

  async list(accountId: number): Promise<McpToken[]> {
    return this.sql<McpToken[]>`
      select id, name, created_at, revoked_at from mcp_tokens where account_id = ${accountId} order by created_at desc`;
  }

  async revoke(accountId: number, id: number) {
    await this.sql`update mcp_tokens set revoked_at = now() where id = ${id} and account_id = ${accountId} and revoked_at is null`;
  }

  async accountFor(token: string): Promise<number | null> {
    const [row] = await this.sql`select account_id from mcp_tokens where token_hash = ${hash(token)} and revoked_at is null`;
    return row ? (row.accountId as number) : null;
  }
}
