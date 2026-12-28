// Time-zone helpers built on Intl. Dates are 'YYYY-MM-DD' strings (calendar days in the user's zone);
// instants are JS Dates (UTC). Weekdays: 0 = Sunday … 6 = Saturday.

const formatters = new Map<string, Intl.DateTimeFormat>();
export const MAX_FORMATTERS = 200;

function reuseFormatter(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', options);
    if (formatters.size >= MAX_FORMATTERS) formatters.clear();
    formatters.set(key, f);
  }
  return f;
}

function partsFormatter(tz: string): Intl.DateTimeFormat {
  return reuseFormatter(tz, {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatInstant(instant: Date, options: Intl.DateTimeFormatOptions): string {
  return Number.isNaN(instant.getTime()) ? String(instant) : reuseFormatter(JSON.stringify(options), options).format(instant);
}

function zonedParts(instant: Date, tz: string) {
  const p: Record<string, number> = {};
  for (const { type, value } of partsFormatter(tz).formatToParts(instant)) {
    if (type !== 'literal') p[type] = Number(value);
  }
  return p as { year: number; month: number; day: number; hour: number; minute: number; second: number };
}

const utcMs = (y: number, m: number, d: number, hh: number, mm: number, ss: number) => new Date(new Date(0).setUTCFullYear(y, m - 1, d)).setUTCHours(hh, mm, ss);

/** Offset of `tz` from UTC at `instant`, in ms (New York in winter: -5h). */
export function tzOffset(instant: Date, tz: string): number {
  const p = zonedParts(instant, tz);
  const asUtc = utcMs(p.year, p.month, p.day, p.hour, p.minute, p.second);
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

export const pad = (n: number) => String(n).padStart(2, '0');

/** The local calendar date and wall time of an instant in `tz`. */
export function utcToZoned(instant: Date, tz: string): { date: string; time: string; weekday: number } {
  const p = zonedParts(instant, tz);
  const date = `${String(p.year).padStart(4, '0')}-${pad(p.month)}-${pad(p.day)}`;
  return { date, time: `${pad(p.hour)}:${pad(p.minute)}`, weekday: weekdayOf(date) };
}

/**
 * The instant at local `date` + wall `time` ('HH:MM' or 'HH:MM:SS') in `tz`.
 * Times skipped by spring-forward resolve to the later side (02:30 → 03:30); repeated
 * fall-back times resolve to the first occurrence.
 */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm, ss = 0] = time.split(':').map(Number);
  const guess = utcMs(y, m, d, hh, mm, ss);
  const before = tzOffset(new Date(guess - 86_400_000), tz);
  const after = tzOffset(new Date(guess + 86_400_000), tz);
  const first = new Date(guess - before);
  if (before === after) return first;
  const second = new Date(guess - after);
  const fits = (at: Date) => utcToZoned(at, tz).time === time.slice(0, 5);
  return !fits(first) && fits(second) ? second : first;
}

export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole days from a to b ('2026-01-01' → '2026-01-03' = 2). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

export function todayIn(tz: string, now = new Date()): string {
  return utcToZoned(now, tz).date;
}

export type DaySpan = { from: string; to: string };

export function wholeDays(start: Date, end: Date | null, tz: string): DaySpan | null {
  if (!end) return null;
  const from = utcToZoned(start, tz).date;
  const dayAfter = utcToZoned(end, tz).date;
  const startsDay = (at: Date, date: string) => at.getTime() === zonedToUtc(date, '00:00', tz).getTime();
  return from < dayAfter && startsDay(start, from) && startsDay(end, dayAfter) ? { from, to: addDays(dayAfter, -1) } : null;
}

export function wholeDayTimes({ from, to }: DaySpan, tz: string): { startsAt: Date; endsAt: Date; minutes: number } {
  const startsAt = zonedToUtc(from, '00:00', tz);
  const endsAt = zonedToUtc(addDays(to, 1), '00:00', tz);
  return { startsAt, endsAt, minutes: (endsAt.getTime() - startsAt.getTime()) / 60_000 };
}

/** Inclusive list of dates from `from` to `to`. */
export function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/**
 * First and last class: the first and last days inside the semester that fall on a meeting weekday (the semester's
 * own dates when there are no meetings, or none land inside it).
 */
export function fitDates(semesterStart: string, semesterEnd: string, weekdays: number[]): { startDate: string; endDate: string } {
  const days = new Set(weekdays);
  let start = semesterStart;
  let end = semesterEnd;
  for (let i = 0; i < 7 && !days.has(weekdayOf(start)) && start < semesterEnd; i++) start = addDays(start, 1);
  for (let i = 0; i < 7 && !days.has(weekdayOf(end)) && end > semesterStart; i++) end = addDays(end, -1);
  return days.size && days.has(weekdayOf(start)) && start <= end ? { startDate: start, endDate: end } : { startDate: semesterStart, endDate: semesterEnd };
}
