import { addDays, dateRange, pad, utcToZoned, zonedToUtc } from './time.js';

export type Block = { startsAt: Date; endsAt: Date };

const MINUTE = 60_000;
const BUFFER = 15 * MINUTE;
const LEAD = 30 * MINUTE;
const ALL_DAY = 24 * 60 * MINUTE;
const RANGE_DAYS = 28;
const STEP = 30;
const SHORTEST = 60;
const LONGEST = 90;
const OPENS = 9 * 60;
const CLOSES = 22 * 60;
const NOON = 12 * 60;
const FAVORITE = 15 * 60;

const clock = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

const rank = (start: number) => (start < NOON ? CLOSES : 0) + Math.abs(start - FAVORITE);
const STARTS = Array.from({ length: (CLOSES - OPENS) / STEP }, (_, i) => OPENS + i * STEP).sort((a, b) => rank(a) - rank(b));

function split(minutes: number): number[] {
  if (minutes < SHORTEST) return [STEP];
  const count = Math.ceil(minutes / LONGEST);
  const longer = minutes / STEP - count * (SHORTEST / STEP);
  return Array.from({ length: count }, (_, i) => (i < longer ? LONGEST : SHORTEST));
}

function spread<T>(days: T[], count: number): T[] {
  if (count === 1) return days.slice(0, 1);
  return Array.from({ length: count }, (_, i) => days[Math.round((i * (days.length - 1)) / (count - 1))]);
}

export function planSessions({ now, due, minutes, busy, tz }: { now: Date; due: Date; minutes: number; busy: Block[]; tz: string }): { sessions: Block[]; missing: number } {
  const earliest = now.getTime() + LEAD;
  const taken = busy.filter((b) => b.endsAt.getTime() - b.startsAt.getTime() < ALL_DAY);
  const lastDay = utcToZoned(due, tz).date;
  const today = utcToZoned(new Date(earliest), tz).date;
  const horizon = addDays(lastDay, -RANGE_DAYS);
  const days = dateRange(today > horizon ? today : horizon, lastDay);
  const sessions: Block[] = [];
  const perDay = new Map<string, number>();
  const planned = (date: string) => perDay.get(date) ?? 0;

  const slot = (date: string, length: number): Block | undefined => {
    const close = Math.min(zonedToUtc(date, clock(CLOSES), tz).getTime(), due.getTime());
    for (const start of STARTS) {
      const from = zonedToUtc(date, clock(start), tz).getTime();
      const to = from + length * MINUTE;
      if (from >= earliest && to <= close && !taken.some((b) => from < b.endsAt.getTime() + BUFFER && to > b.startsAt.getTime() - BUFFER)) {
        return { startsAt: new Date(from), endsAt: new Date(to) };
      }
    }
  };

  let remaining = Math.ceil(minutes / STEP) * STEP;
  while (remaining > 0) {
    const open = days.filter((d) => slot(d, Math.min(remaining, SHORTEST)));
    if (!open.length) break;
    const fewest = Math.min(...open.map(planned));
    const next = open.filter((d) => planned(d) === fewest);
    const wanted = split(remaining).slice(0, next.length);
    spread(next, wanted.length).forEach((date, i) => {
      const length = Math.min(wanted[i], remaining);
      const shortest = Math.min(length, SHORTEST);
      const found = slot(date, length) ?? slot(date, shortest);
      if (!found) return;
      sessions.push(found);
      taken.push(found);
      perDay.set(date, planned(date) + 1);
      remaining -= (found.endsAt.getTime() - found.startsAt.getTime()) / MINUTE;
    });
  }

  return { sessions: sessions.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()), missing: remaining };
}
