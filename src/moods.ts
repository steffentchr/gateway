import { z } from 'zod';
import type { Sql } from './db/db.ts';
import { GatewayError, NotFoundError } from './errors.ts';

export const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Day = (typeof DAYS)[number];

export const DEFAULT_MOOD = {
  name: "What's going on",
  prompt:
    'Show me the latest across all my platforms, collated into what is going on: the stories and conversations that matter most right now. ' +
    'Recommend people, groups and platforms that fit who I am and what I care about.',
};

export interface MoodWindow {
  days: Day[];
  start: string;
  end: string;
}

export interface Mood {
  id: number;
  name: string;
  prompt: string;
  windows: MoodWindow[];
  prioritiseCloseFriends: boolean;
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, 'use HH:MM');

export const moodWindowSchema = z
  .object({ days: z.array(z.enum(DAYS)).min(1), start: time, end: time })
  .refine((w) => w.start < w.end, { message: 'a window must end after it starts, on the same day', path: ['end'] });

export function isValidTimeZone(tz: string) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// Windows are wall-clock times, so they are compared as local date and time strings;
// that holds across daylight saving changes without any offset arithmetic.
export function localTime(at: Date, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short', hourCycle: 'h23',
    }).formatToParts(at).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, day: parts.weekday.toLowerCase() as Day };
}

function overlaps(a: MoodWindow, b: MoodWindow) {
  return a.days.some((d) => b.days.includes(d)) && a.start < b.end && b.start < a.end;
}

export type MoodListener = (accountId: number, moodId: number) => Promise<void>;

export class Moods {
  private readonly sql: Sql;
  private readonly now: () => Date;
  private readonly becameCurrent: MoodListener[] = [];
  private readonly saved: MoodListener[] = [];

  constructor(sql: Sql, now: () => Date) {
    this.sql = sql;
    this.now = now;
  }

  // Every route into a mood becoming current (by hand, by window, by deletion) ends here.
  onBecameCurrent(listener: MoodListener) {
    this.becameCurrent.push(listener);
  }

  // Called when a mood is created, or its name or prompt changes.
  onSaved(listener: MoodListener) {
    this.saved.push(listener);
  }

  async createDefault(accountId: number) {
    const mood = await this.create(accountId, { ...DEFAULT_MOOD, windows: [] });
    await this.setCurrent(accountId, mood.id);
  }

  async list(accountId: number): Promise<Mood[]> {
    return this.sql<Mood[]>`select id, name, prompt, windows, prioritise_close_friends from moods where account_id = ${accountId} order by id`;
  }

  async get(accountId: number, moodId: number): Promise<Mood> {
    const [mood] = await this.sql<Mood[]>`select id, name, prompt, windows, prioritise_close_friends from moods where id = ${moodId} and account_id = ${accountId}`;
    if (!mood) throw new NotFoundError(`Unknown mood: ${moodId}`);
    return mood;
  }

  async current(accountId: number): Promise<Mood & { since: Date; timeZone: string }> {
    const [row] = await this.sql`select current_mood_id, current_mood_since, time_zone from accounts where id = ${accountId}`;
    return { ...(await this.get(accountId, row.currentMoodId)), since: row.currentMoodSince, timeZone: row.timeZone };
  }

  async create(accountId: number, input: { name: string; prompt: string; windows?: unknown }): Promise<Mood> {
    const fields = this.validate({ name: input.name, prompt: input.prompt });
    const windows = await this.validateWindows(accountId, null, input.windows ?? []);
    const [mood] = await this.sql<Mood[]>`
      insert into moods (account_id, name, prompt, windows) values (${accountId}, ${fields.name}, ${fields.prompt}, ${this.sql.json(windows as any)})
      returning id, name, prompt, windows, prioritise_close_friends`;
    for (const listener of this.saved) await listener(accountId, mood.id);
    return mood;
  }

  async update(
    accountId: number,
    moodId: number,
    input: { name?: string; prompt?: string; windows?: unknown; prioritiseCloseFriends?: boolean },
  ): Promise<Mood> {
    const existing = await this.get(accountId, moodId);
    const fields = this.validate({ name: input.name ?? existing.name, prompt: input.prompt ?? existing.prompt });
    const windows = input.windows === undefined ? existing.windows : await this.validateWindows(accountId, moodId, input.windows);
    const [mood] = await this.sql<Mood[]>`
      update moods set name = ${fields.name}, prompt = ${fields.prompt}, windows = ${this.sql.json(windows as any)},
        prioritise_close_friends = ${input.prioritiseCloseFriends ?? existing.prioritiseCloseFriends}
      where id = ${moodId} returning id, name, prompt, windows, prioritise_close_friends`;
    const changesWhatItShows =
      fields.name !== existing.name || fields.prompt !== existing.prompt || mood.prioritiseCloseFriends !== existing.prioritiseCloseFriends;
    if (changesWhatItShows) for (const listener of this.saved) await listener(accountId, mood.id);
    return mood;
  }

  async delete(accountId: number, moodId: number) {
    await this.get(accountId, moodId);
    const [{ count }] = await this.sql`select count(*)::int as count from moods where account_id = ${accountId}`;
    if (count <= 1) throw new GatewayError("You can't delete your last mood");
    const [account] = await this.sql`select current_mood_id from accounts where id = ${accountId}`;
    if (account.currentMoodId === moodId) {
      const [fallback] = await this.sql`
        select id from moods where account_id = ${accountId} and id <> ${moodId}
        order by last_current_at desc nulls last, id limit 1`;
      await this.setCurrent(accountId, fallback.id);
    }
    await this.sql`delete from moods where id = ${moodId}`;
  }

  async setCurrent(accountId: number, moodId: number) {
    await this.get(accountId, moodId);
    const at = this.now();
    await this.sql`update accounts set current_mood_id = ${moodId}, current_mood_since = ${at} where id = ${accountId}`;
    await this.sql`update moods set last_current_at = ${at} where id = ${moodId}`;
    for (const listener of this.becameCurrent) await listener(accountId, moodId);
  }

  async setTimeZone(accountId: number, timeZone: string) {
    if (!isValidTimeZone(timeZone)) throw new GatewayError(`Unknown time zone: ${timeZone}`);
    await this.sql`update accounts set time_zone = ${timeZone} where id = ${accountId}`;
  }

  // A mood becomes current when one of its windows has started since the current mood was last set,
  // so a manual switch holds until the next window start.
  async applyWindows() {
    const at = this.now();
    const accounts = await this.sql`select id, time_zone, current_mood_id, current_mood_since from accounts where current_mood_id is not null`;
    for (const account of accounts) {
      const local = localTime(at, account.timeZone);
      const since = localTime(account.currentMoodSince, account.timeZone);
      const sinceStamp = `${since.date} ${since.time}`;
      for (const mood of await this.list(account.id)) {
        const started = mood.windows.some(
          (w) => w.days.includes(local.day) && w.start <= local.time && local.time < w.end && `${local.date} ${w.start}` > sinceStamp,
        );
        if (started) {
          await this.setCurrent(account.id, mood.id);
          break;
        }
      }
    }
  }

  private validate(fields: { name: string; prompt: string }) {
    const name = fields.name.trim();
    const prompt = fields.prompt.trim();
    if (!name) throw new GatewayError('A mood needs a name');
    if (!prompt) throw new GatewayError('A mood needs a prompt');
    return { name, prompt };
  }

  private async validateWindows(accountId: number, moodId: number | null, input: unknown): Promise<MoodWindow[]> {
    const parsed = z.array(moodWindowSchema).safeParse(input);
    if (!parsed.success) {
      throw new GatewayError(`Invalid windows: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
    }
    const windows = parsed.data.map((w) => ({ days: DAYS.filter((d) => w.days.includes(d)), start: w.start, end: w.end }));
    const others = (await this.list(accountId)).filter((m) => m.id !== moodId);
    for (const w of windows) {
      const clash = others.find((m) => m.windows.some((o) => overlaps(w, o)));
      if (clash) throw new GatewayError(`The window ${w.days.join(', ')} ${w.start}–${w.end} overlaps a window of "${clash.name}"`);
    }
    return windows;
  }
}

// The web form writes windows one per line, e.g. "mon tue wed 07:00-09:00".
export function parseWindowLines(text: string): MoodWindow[] {
  return text
    .split('\n')
    .map((line) => line.trim().toLowerCase())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^([a-z ,]+?)\s+(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})$/);
      if (!match) throw new GatewayError(`Can't read the window "${line}"; write it like "mon tue 07:00-09:00"`);
      return { days: match[1].split(/[ ,]+/).filter(Boolean) as Day[], start: match[2], end: match[3] };
    });
}

export function formatWindow(w: MoodWindow) {
  return `${w.days.join(' ')} ${w.start}-${w.end}`;
}
