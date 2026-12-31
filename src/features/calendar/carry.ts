import { addDays, daysBetween, utcToZoned, zonedToUtc } from '../../../shared/time';
import { formatDate, hhmm } from '../../lib/format';
import { isAllDay, itemDates, type CalendarItem } from './build-items';
import { canMove, movedTo, type Place } from './move-day';

const SNAP = 15;
const EXAM_MINUTES = 60;
const LAST_MINUTE = 24 * 60 - 1;
const DAY_STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 };
const WEEK_STEP: Record<string, number> = { ArrowUp: -7, ArrowDown: 7 };

export const isArrow = (key: string) => key in DAY_STEP || key in WEEK_STEP;

export type Spot = { date: string; minute: number };
export type Held = { by: 'time' | 'day'; from: Spot; at: Spot };

function minuteOf(instant: Date, tz: string) {
  const [h, m] = utcToZoned(instant, tz).time.split(':').map(Number);
  return h * 60 + m;
}

export function pickUp(item: CalendarItem, days: string[], view: 'hours' | 'month', tz: string): Held | { stuck: string } {
  if (!canMove(item)) return { stuck: `${item.title} repeats every week. To move it, open it and choose Edit.` };
  const by = view === 'month' || isAllDay(item.startsAt, item.endsAt, tz) ? 'day' : 'time';
  if (by === 'time' && item.date < days[0]) return { stuck: `${item.title} starts on ${formatDate(item.date)}. Go to that day to move it.` };
  const from = { date: itemDates(item, days[0], days[days.length - 1], tz)[0], minute: minuteOf(item.startsAt, tz) };
  return { by, from, at: from };
}

export function carryStep(at: Spot, key: string, { from, days, by, tz }: Pick<Held, 'from' | 'by'> & { days: string[]; tz: string }): Spot {
  const over = DAY_STEP[key] ?? (by === 'day' ? WEEK_STEP[key] : 0);
  if (over) return { ...at, date: days[days.indexOf(at.date) + over] ?? at.date };

  const instant = (minute: number) => zonedToUtc(at.date, hhmm(minute), tz);
  let minute = minuteOf(instant(at.minute), tz);
  for (;;) {
    const steps = (minute - from.minute) / SNAP;
    const wanted = from.minute + SNAP * (key === 'ArrowDown' ? Math.floor(steps) + 1 : Math.ceil(steps) - 1);
    const next = Math.min(Math.max(wanted, 0), LAST_MINUTE);
    if (next === minute) return at;
    if (minuteOf(instant(next), tz) === next) return { ...at, minute: next };
    minute = next;
  }
}

export const isBack = ({ from, at }: Held) => at.date === from.date && at.minute === from.minute;

export function carriedTo(item: CalendarItem, { by, from, at }: Held, tz: string): Place {
  return by === 'day' ? movedTo(item, addDays(item.date, daysBetween(from.date, at.date)), tz) : { start: zonedToUtc(at.date, hhmm(at.minute), tz) };
}

export function landed(item: CalendarItem, { start, minutes }: Place, tz: string): CalendarItem {
  const kept = item.endsAt && (item.endsAt.getTime() - item.startsAt.getTime()) / 60_000;
  const length = item.endsAt && (minutes ?? item.event?.duration_minutes ?? item.coursework?.duration_minutes ?? (item.type === 'exam' ? EXAM_MINUTES : kept));
  return { ...item, date: utcToZoned(start, tz).date, startsAt: start, endsAt: length ? new Date(start.getTime() + length * 60_000) : null };
}
