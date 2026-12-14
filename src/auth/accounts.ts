import { createHash, randomInt } from 'node:crypto';
import type { Sql } from '../db/db.ts';
import { GatewayError } from '../errors.ts';
import type { Mailer } from './mail.ts';

export interface Account {
  id: number;
  email: string;
  timeZone: string;
  onboardedAt: Date | null;
  layout: Layout;
}

export const LAYOUTS = ['cards', 'compact', 'people'] as const;
export type Layout = (typeof LAYOUTS)[number];

type Purpose = 'sign-in' | 'change-email';

const CODE_MINUTES = 10;
// Guessing a 6-digit code needs about a million tries; five wrong ones burn it.
const MAX_WRONG = 5;

const hash = (email: string, code: string) => createHash('sha256').update(`${email}:${code}`).digest('hex');

export function normaliseEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new GatewayError("That doesn't look like an email address");
  return email;
}

// The one place that decides who may sign in: email plus a code sent to it.
// Signing up and signing in are the same; any address that confirms a code gets an account.
export class Accounts {
  private readonly sql: Sql;
  private readonly mailer: Mailer;
  private readonly now: () => Date;
  private readonly onCreated: (account: Account) => Promise<void>;

  constructor(sql: Sql, mailer: Mailer, now: () => Date, onCreated: (account: Account) => Promise<void>) {
    this.sql = sql;
    this.mailer = mailer;
    this.now = now;
    this.onCreated = onCreated;
  }

  async sendSignInCode(email: string) {
    await this.sendCode(normaliseEmail(email), 'sign-in', null);
  }

  async signIn(emailInput: string, code: string): Promise<{ account: Account; isNew: boolean }> {
    const email = normaliseEmail(emailInput);
    await this.useCode(email, 'sign-in', null, code);
    // xmax = 0 only for a freshly inserted row, so two first sign-ins at once create the account once.
    const [row] = await this.sql`
      insert into accounts (email) values (${email})
      on conflict (email) do update set email = excluded.email
      returning id, email, time_zone, onboarded_at, layout, (xmax = 0) as inserted`;
    const account: Account = { id: row.id, email: row.email, timeZone: row.timeZone, onboardedAt: row.onboardedAt, layout: row.layout };
    if (row.inserted) await this.onCreated(account);
    return { account, isNew: row.inserted };
  }

  async sendEmailChangeCode(accountId: number, newEmail: string) {
    const email = normaliseEmail(newEmail);
    const [taken] = await this.sql`select 1 from accounts where email = ${email}`;
    if (taken) throw new GatewayError('Another account already uses that address');
    await this.sendCode(email, 'change-email', accountId);
  }

  async changeEmail(accountId: number, newEmail: string, code: string) {
    const email = normaliseEmail(newEmail);
    await this.useCode(email, 'change-email', accountId, code);
    await this.sql`update accounts set email = ${email} where id = ${accountId}`;
  }

  async find(id: number): Promise<Account | null> {
    const [account] = await this.sql<Account[]>`select id, email, time_zone, onboarded_at, layout from accounts where id = ${id}`;
    return account ?? null;
  }

  async setLayout(id: number, layout: string) {
    if (!(LAYOUTS as readonly string[]).includes(layout)) throw new GatewayError(`Unknown layout ${layout}; use ${LAYOUTS.join(', ')}`);
    await this.sql`update accounts set layout = ${layout} where id = ${id}`;
  }

  async markOnboarded(id: number) {
    await this.sql`update accounts set onboarded_at = coalesce(onboarded_at, ${this.now()}) where id = ${id}`;
  }

  private async sendCode(email: string, purpose: Purpose, accountId: number | null) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const now = this.now();
    await this.sql.begin(async (tx) => {
      // A new code voids any earlier one for the same address and purpose.
      await tx`update sign_in_codes set used_at = ${now} where email = ${email} and purpose = ${purpose} and used_at is null`;
      await tx`
        insert into sign_in_codes (email, purpose, account_id, code_hash, expires_at)
        values (${email}, ${purpose}, ${accountId}, ${hash(email, code)}, ${new Date(now.getTime() + CODE_MINUTES * 60_000)})`;
    });
    await this.mailer.send({
      to: email,
      subject: `${code} is your Gateway code`,
      text: `Your Gateway code is ${code}.\n\nIt works for ${CODE_MINUTES} minutes. If you didn't ask for it, you can ignore this email.`,
    });
  }

  private async useCode(email: string, purpose: Purpose, accountId: number | null, code: string) {
    const now = this.now();
    const [row] = await this.sql`
      select id, code_hash, expires_at, wrong_attempts, used_at from sign_in_codes
      where email = ${email} and purpose = ${purpose} ${accountId === null ? this.sql`` : this.sql`and account_id = ${accountId}`}
      order by id desc limit 1`;
    if (!row || row.usedAt) throw new GatewayError('That code has been used or replaced. Ask for a new one.');
    if (row.expiresAt <= now) throw new GatewayError('That code has expired. Ask for a new one.');
    if (row.codeHash !== hash(email, code.trim())) {
      const wrong = row.wrongAttempts + 1;
      await this.sql`
        update sign_in_codes set wrong_attempts = ${wrong}, used_at = ${wrong >= MAX_WRONG ? now : null} where id = ${row.id}`;
      throw new GatewayError(wrong >= MAX_WRONG ? 'Too many wrong codes. Ask for a new one.' : "That code isn't right. Check the email and try again.");
    }
    await this.sql`update sign_in_codes set used_at = ${now} where id = ${row.id}`;
  }
}
