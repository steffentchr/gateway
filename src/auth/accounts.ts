import type { Sql } from '../db/db.ts';
import { parseUserList, verifyPassword } from './passwords.ts';

export interface Account {
  id: number;
  username: string;
  timeZone: string;
}

// The one place that decides who may sign in. Swapping the user list for
// another mechanism means replacing this module.
export class Accounts {
  private readonly sql: Sql;
  private readonly users: Map<string, string>;
  private readonly onCreated: (account: Account) => Promise<void>;

  constructor(sql: Sql, userList: string, onCreated: (account: Account) => Promise<void>) {
    this.sql = sql;
    this.users = parseUserList(userList);
    this.onCreated = onCreated;
  }

  async signIn(username: string, password: string): Promise<{ account: Account; isNew: boolean } | null> {
    const name = username.trim().toLowerCase();
    const hash = this.users.get(name);
    if (!hash || !verifyPassword(password, hash)) return null;

    const [existing] = await this.sql<Account[]>`select id, username, time_zone from accounts where username = ${name}`;
    if (existing) return { account: existing, isNew: false };

    const [account] = await this.sql<Account[]>`
      insert into accounts (username) values (${name})
      on conflict (username) do update set username = excluded.username
      returning id, username, time_zone`;
    await this.onCreated(account);
    return { account, isNew: true };
  }

  // A user taken off the list loses access, even with a valid session or token.
  async find(id: number): Promise<Account | null> {
    const [account] = await this.sql<Account[]>`select id, username, time_zone from accounts where id = ${id}`;
    return account && this.users.has(account.username) ? account : null;
  }
}
