import { localTime } from '../moods.ts';

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

// "today 14:05", "yesterday 09:30" or a date, in the account's time zone.
export function when(iso: string, now: Date, timeZone: string) {
  const at = localTime(new Date(iso), timeZone);
  const today = localTime(now, timeZone).date;
  const yesterday = localTime(new Date(now.getTime() - 86_400_000), timeZone).date;
  if (at.date === today) return `today ${at.time}`;
  if (at.date === yesterday) return `yesterday ${at.time}`;
  return at.date;
}
