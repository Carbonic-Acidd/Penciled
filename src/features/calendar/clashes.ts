import { eventOccurrences, type Occurrence, type RecurringEvent } from '../../../shared/recurrence';
import { addDays, utcToZoned, zonedToUtc } from '../../../shared/time';
import { formatDate, formatTime } from '../../lib/format';
import { buildItems, isAllDay, type CalendarData, type CalendarItem } from './build-items';
import { shortTitle } from './item-chip';

export type Plan = RecurringEvent;
export type Taken = CalendarItem & { endsAt: Date };
export type Span = Pick<Occurrence, 'startsAt' | 'endsAt'>;

const HOUR_MS = 3_600_000;
const LONGEST_MS = 31 * 24 * HOUR_MS;
const FIRST_HOUR = '08:00';
const LAST_HOUR = '20:00';

export const isPickableDate = (date: string) => /^(19|20|21)\d\d-\d\d-\d\d$/.test(date);

const overlap = (a: Span, b: Span) => a.startsAt < b.endsAt && a.endsAt > b.startsAt;
const isWholeDays = ({ startsAt, endsAt }: Span, tz: string) => isAllDay(startsAt, endsAt, tz) && [startsAt, endsAt].every((d) => utcToZoned(d, tz).time === '00:00');

export function plannedTime(plan: Plan, tz: string, today: string): Occurrence | null {
  const length = plan.duration_minutes * 60_000;
  if (length <= 0 || length > LONGEST_MS) return null;
  const start = utcToZoned(new Date(plan.starts_at), tz).date;
  const from = plan.repeat === 'weekly' && start < today ? today : start;
  const first = eventOccurrences(plan, from, addDays(from, 6), tz).find((o) => o.date >= from);
  return first && !isWholeDays(first, tz) ? first : null;
}

export function takingTime({ data, from, to, tz, except }: { data: CalendarData; from: string; to: string; tz: string; except: string }): Taken[] {
  return buildItems(data, from, to, tz).filter((i): i is Taken => !!i.endsAt && !i.isCompleted && i.itemId !== except && !isWholeDays({ startsAt: i.startsAt, endsAt: i.endsAt }, tz));
}

export const clashesWith = (time: Span, items: Taken[]) => items.filter((i) => overlap(time, i));

export function clashLine({ time, clashes, weekly, tz }: { time: Occurrence; clashes: Taken[]; weekly: 'First' | 'Next' | false; tz: string }): string {
  const [first, ...more] = clashes;
  const day = formatDate(time.date);
  if (!first) return weekly ? `${weekly} on ${day}` : '';
  const weekday = first.date === time.date ? '' : `${formatDate(first.date, { weekday: 'short' })} `;
  const when = isAllDay(first.startsAt, first.endsAt, tz) ? '' : `, ${weekday}${formatTime(first.startsAt, tz)}–${formatTime(first.endsAt, tz)}`;
  const rest = more.length === 1 ? ` and ${shortTitle(more[0])}` : more.length ? ` and ${more.length} more` : when;
  return `${weekly ? `${day} overlaps` : 'Overlaps'} ${shortTitle(first)}${rest}`;
}

export function dayWindow(date: string, spans: Span[], tz: string): Span {
  const [midnight, first, last, nextMidnight] = [zonedToUtc(date, '00:00', tz), zonedToUtc(date, FIRST_HOUR, tz), zonedToUtc(date, LAST_HOUR, tz), zonedToUtc(addDays(date, 1), '00:00', tz)].map(Number);
  const partial = spans.filter((s) => +s.startsAt > midnight || +s.endsAt < nextMidnight);
  const earliest = Math.min(first, ...partial.map((s) => Math.floor(+s.startsAt / HOUR_MS) * HOUR_MS));
  const latest = Math.max(last, ...partial.map((s) => Math.ceil(+s.endsAt / HOUR_MS) * HOUR_MS));
  return { startsAt: new Date(Math.max(midnight, earliest)), endsAt: new Date(Math.min(nextMidnight, latest)) };
}
