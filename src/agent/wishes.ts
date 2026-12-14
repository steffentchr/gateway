import type { Sql } from '../db/db.ts';
import { GatewayError, NotFoundError } from '../errors.ts';
import type { WishProposal } from '../generation/engine.ts';

export interface Wish {
  id: number;
  text: string;
  platformId: string | null;
  active: boolean;
  proposed: boolean;
}

// The user's wishes: written by them and active at once, or proposed by a run and waiting for a tick.
export class Wishes {
  private readonly sql: Sql;

  constructor(sql: Sql) {
    this.sql = sql;
  }

  async list(accountId: number): Promise<Wish[]> {
    return this.sql<Wish[]>`select id, text, platform_id, active, proposed from wishes where account_id = ${accountId} order by active desc, id`;
  }

  async active(accountId: number): Promise<string[]> {
    return (await this.list(accountId)).filter((w) => w.active).map((w) => w.text);
  }

  async add(accountId: number, text: string) {
    const clean = text.trim();
    if (!clean) throw new GatewayError('Write the wish first');
    await this.sql`
      insert into wishes (account_id, text, active) values (${accountId}, ${clean}, true)
      on conflict (account_id, lower(text)) do update set active = true`;
  }

  async propose(accountId: number, proposals: WishProposal[]) {
    for (const w of proposals) {
      await this.sql`
        insert into wishes (account_id, text, platform_id, proposed) values (${accountId}, ${w.text}, ${w.platform_id}, true)
        on conflict (account_id, lower(text)) do nothing`;
    }
  }

  async set(accountId: number, wishId: number, active: boolean) {
    const rows = await this.sql`update wishes set active = ${active} where id = ${wishId} and account_id = ${accountId} returning 1`;
    if (!rows.length) throw new NotFoundError(`Unknown wish: ${wishId}`);
  }

  async remove(accountId: number, wishId: number) {
    await this.sql`delete from wishes where id = ${wishId} and account_id = ${accountId}`;
  }
}
