import { isAllDay, type CalendarItem } from './build-items';

type Timed = Pick<CalendarItem, 'key' | 'startsAt' | 'endsAt'>;
export type NowAt = { running: string[]; gap: number | null };

export function nowAt(sortedToday: Timed[], now: Date, tz: string): NowAt | null {
  const timed = sortedToday.filter((i) => !isAllDay(i.startsAt, i.endsAt, tz));
  if (!timed.length) return null;
  const running = timed.filter((i) => i.endsAt && i.startsAt <= now && now < i.endsAt).map((i) => i.key);
  if (running.length) return { running, gap: null };
  const next = sortedToday.findIndex((i) => i.startsAt > now);
  return { running: [], gap: next === -1 ? sortedToday.length : next };
}
