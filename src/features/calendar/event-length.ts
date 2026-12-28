import { classOccurrences } from '../../../shared/recurrence';
import { replacedMeetings } from '../../../shared/replace-class';
import { addDays, utcToZoned, zonedToUtc } from '../../../shared/time';
import { hhmm } from '../../lib/format';
import type { CalendarItem } from './build-items';

const DAY = 24 * 60;
const SNAP = 15;
const HOUR_MS = 3_600_000;

const classOf = (item: CalendarItem) => item.cls && { ...item.cls, patterns: item.cls.class_patterns };

export function canResize(item: CalendarItem, date: string, tz: string): boolean {
  if (!item.endsAt || utcToZoned(new Date(item.endsAt.getTime() - 1), tz).date !== date) return false;
  if (item.event) return item.event.repeat !== 'weekly';
  const cls = classOf(item);
  return item.coursework?.kind === 'exam' && !(cls && replacedMeetings(cls, item.coursework, tz).length);
}

export function draggedEnd(item: CalendarItem, part: { date: string; start: number; end: number }, by: number, tz: string): Date {
  const { date, start, end } = part;
  const mark = Math.round((end + by) / SNAP) * SNAP;
  const shortest = Math.min(end, Math.ceil(start / SNAP + 1) * SNAP);
  const minute = Math.abs(by) <= Math.abs(end + by - mark) ? end : Math.min(Math.max(mark, shortest), DAY);
  if (minute === end) return item.endsAt!;
  const wall = minute === DAY ? zonedToUtc(addDays(date, 1), '00:00', tz) : zonedToUtc(date, hhmm(minute), tz);
  const again = new Date(wall.getTime() + HOUR_MS);
  const repeats = utcToZoned(again, tz).time === utcToZoned(wall, tz).time;
  const endsAt = repeats && (minute > end ? wall : again) <= item.endsAt! ? again : wall;
  const cls = item.coursework && classOf(item);
  const nextClass = cls && classOccurrences(cls, date, date, tz).find((o) => o.startsAt >= item.endsAt!);
  return nextClass && nextClass.startsAt < endsAt ? nextClass.startsAt : endsAt;
}
