import type { Sql } from './db/db.ts';
import type { Directory } from './directory.ts';

export interface Connection {
  platformId: string;
  connectedAt: Date;
  pushedAt: Date | null;
}

export class Connections {
  private readonly sql: Sql;
  private readonly directory: Directory;
  private readonly onChanged: (accountId: number) => Promise<void>;

  // onChanged runs when the set of connected platforms changes, since that changes what feeds the moods.
  constructor(sql: Sql, directory: Directory, onChanged: (accountId: number) => Promise<void>) {
    this.sql = sql;
    this.directory = directory;
    this.onChanged = onChanged;
  }

  async list(accountId: number): Promise<Connection[]> {
    return this.sql<Connection[]>`
      select c.platform_id, c.connected_at, k.pushed_at
      from connections c join platforms p on p.id = c.platform_id
      left join capsules k on k.account_id = c.account_id and k.platform_id = c.platform_id
      where c.account_id = ${accountId} order by p.position`;
  }

  async connect(accountId: number, platformId: string) {
    await this.directory.get(platformId);
    const inserted = await this.sql`
      insert into connections (account_id, platform_id) values (${accountId}, ${platformId})
      on conflict do nothing returning 1`;
    if (inserted.length) await this.onChanged(accountId);
  }

  async disconnect(accountId: number, platformId: string) {
    const deleted = await this.sql`delete from connections where account_id = ${accountId} and platform_id = ${platformId} returning 1`;
    if (deleted.length) await this.onChanged(accountId);
  }

  async isConnected(accountId: number, platformId: string) {
    const [row] = await this.sql`select 1 from connections where account_id = ${accountId} and platform_id = ${platformId}`;
    return Boolean(row);
  }
}
