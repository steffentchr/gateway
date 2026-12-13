import type { Sql } from './db/db.ts';
import type { Directory } from './directory.ts';

export interface Connection {
  platformId: string;
  connectedAt: Date;
}

export class Connections {
  private readonly sql: Sql;
  private readonly directory: Directory;

  constructor(sql: Sql, directory: Directory) {
    this.sql = sql;
    this.directory = directory;
  }

  async list(accountId: number): Promise<Connection[]> {
    return this.sql<Connection[]>`
      select c.platform_id, c.connected_at from connections c join platforms p on p.id = c.platform_id
      where c.account_id = ${accountId} order by p.position`;
  }

  async connect(accountId: number, platformId: string) {
    await this.directory.get(platformId);
    await this.sql`
      insert into connections (account_id, platform_id) values (${accountId}, ${platformId})
      on conflict do nothing`;
  }

  async disconnect(accountId: number, platformId: string) {
    await this.sql`delete from connections where account_id = ${accountId} and platform_id = ${platformId}`;
  }

  async isConnected(accountId: number, platformId: string) {
    const [row] = await this.sql`select 1 from connections where account_id = ${accountId} and platform_id = ${platformId}`;
    return Boolean(row);
  }
}
