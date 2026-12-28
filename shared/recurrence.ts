import { addDays, dateRange, daysBetween, utcToZoned, weekdayOf, wholeDays, wholeDayTimes, zonedToUtc } from './time.js';

// Expands recurring classes and events into concrete occurrences for a range of local dates.
// Patterns are stored as local wall-clock times so 2pm stays 2pm across daylight-saving changes.

export type WeeklyPattern = {
  id?: string;
  kind?: string;
  weekdays: number[];
  start_time: string;
  end_time: string;
  location?: string | null;
};

export type RecurringClass = {
  id: string;
  start_date: string;
  end_date: string;
  patterns: WeeklyPattern[];
};

export type RecurringEvent = {
  id: string;
  starts_at: string;
  duration_minutes: number;
  repeat: string;
  weekdays: number[];
  repeat_until: string | null;
  timezone?: string | null;
};

export type Occurrence = {
  itemId: string;
  date: string;
  startsAt: Date;
  endsAt: Date;
  location?: string | null;
  /** The class meeting pattern it comes from. */
  patternId?: string;
  /** Class meetings: local start time "HH:MM", which with `date` names the meeting (per-meeting completion key). */
  time?: string;
};

/** Meeting occurrences of a class whose start date falls in [from, to]. Office hours are excluded. */
export function classOccurrences(cls: RecurringClass, from: string, to: string, tz: string): Occurrence[] {
  const start = cls.start_date > from ? cls.start_date : from;
  const end = cls.end_date < to ? cls.end_date : to;
  const out: Occurrence[] = [];
  if (start > end) return out;
  for (const date of dateRange(start, end)) {
    const weekday = weekdayOf(date);
    for (const p of cls.patterns) {
      if ((p.kind ?? 'meeting') !== 'meeting' || !p.weekdays.includes(weekday)) continue;
      out.push({
        itemId: cls.id,
        date,
        startsAt: zonedToUtc(date, p.start_time, tz),
        endsAt: zonedToUtc(date, p.end_time, tz),
        location: p.location,
        patternId: p.id,
        time: p.start_time.slice(0, 5),
      });
    }
  }
  return out.sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
}

const ZONES_APART = 2;

/** Occurrences of an event that overlap the local dates [from, to] (multi-day events included). */
export function eventOccurrences(event: RecurringEvent, from: string, to: string, tz: string): Occurrence[] {
  const first = new Date(event.starts_at);
  const durationMs = event.duration_minutes * 60_000;
  const rangeStart = zonedToUtc(from, '00:00', tz).getTime();
  const rangeEnd = zonedToUtc(addDays(to, 1), '00:00', tz).getTime();
  const overlaps = (s: number) => s < rangeEnd && s + durationMs > rangeStart;

  if (event.repeat !== 'weekly') {
    const s = first.getTime();
    return overlaps(s) ? [{ itemId: event.id, date: utcToZoned(first, tz).date, startsAt: first, endsAt: new Date(s + durationMs) }] : [];
  }

  const own = event.timezone ?? tz;
  const { date: firstDate, time } = utcToZoned(first, own);
  const days = wholeDays(first, new Date(first.getTime() + durationMs), own);
  const endOf = (date: string, s: Date) =>
    days ? wholeDayTimes({ from: date, to: addDays(date, daysBetween(days.from, days.to)) }, own).endsAt : new Date(s.getTime() + durationMs);
  // Start early enough to catch long occurrences that began before the range and still overlap it.
  const lookback = Math.ceil(event.duration_minutes / 1440);
  let start = addDays(from, -lookback - ZONES_APART);
  if (start < firstDate) start = firstDate;
  let end = addDays(to, ZONES_APART);
  if (event.repeat_until && event.repeat_until < end) end = event.repeat_until;

  const out: Occurrence[] = [];
  if (start > end) return out;
  for (const date of dateRange(start, end)) {
    if (!event.weekdays.includes(weekdayOf(date))) continue;
    const s = zonedToUtc(date, days ? '00:00' : time, own);
    if (overlaps(s.getTime())) out.push({ itemId: event.id, date: utcToZoned(s, tz).date, startsAt: s, endsAt: endOf(date, s) });
  }
  return out;
}

export function completionDate(event: Pick<RecurringEvent, 'repeat' | 'timezone'>, o: Pick<Occurrence, 'date' | 'startsAt'>): string {
  return event.repeat === 'weekly' && event.timezone ? utcToZoned(o.startsAt, event.timezone).date : o.date;
}

export function shownDate(event: Pick<RecurringEvent, 'starts_at' | 'timezone'>, completedOn: string, tz: string): string {
  if (!event.timezone || event.timezone === tz) return completedOn;
  const { time } = utcToZoned(new Date(event.starts_at), event.timezone);
  return utcToZoned(zonedToUtc(completedOn, time, event.timezone), tz).date;
}

export function weeklyIn(event: Pick<RecurringEvent, 'starts_at' | 'weekdays' | 'repeat_until' | 'timezone'>, tz: string, at = new Date(event.starts_at)): { weekdays: number[]; until: string | null } {
  const days = daysBetween(utcToZoned(at, event.timezone ?? tz).date, utcToZoned(at, tz).date);
  return {
    weekdays: days ? event.weekdays.map((d) => (d + days + 7) % 7).sort((a, b) => a - b) : event.weekdays,
    until: event.repeat_until && addDays(event.repeat_until, days),
  };
}
