import { replacedMeetings, snapToMeeting } from '../../../shared/replace-class';
import { addDays, daysBetween, utcToZoned, weekdayOf, zonedToUtc } from '../../../shared/time';
import { formatDate, formatTime } from '../../lib/format';
import { isAllDay, type CalendarData, type CalendarItem } from './build-items';

export const DAYS_SHOWN = 14;

export type Place = { start: Date; minutes?: number | null };
export type Placement = Place & { edited: boolean };
export type Shown = Partial<Place> & { edited: boolean };

export const canMove = (item: CalendarItem) => item.type !== 'class' && item.event?.repeat !== 'weekly';

export function firstDayShown(itemDate: string, today: string): string {
  const thisWeek = addDays(today, -weekdayOf(today));
  return itemDate < addDays(thisWeek, DAYS_SHOWN) ? thisWeek : addDays(itemDate, -weekdayOf(itemDate));
}

export function dayAndTime(start: Date, today: string, tz: string): string {
  const { date } = utcToZoned(start, tz);
  const thisWeek = addDays(today, -weekdayOf(today));
  const day = date >= thisWeek && date < addDays(thisWeek, 7) ? formatDate(date, { weekday: 'short' }) : `${formatDate(date)},`;
  return `${day} ${formatTime(start, tz)}`;
}

export function movedTo({ coursework, cls, startsAt, endsAt }: CalendarItem, date: string, tz: string): Place {
  const from = coursework ? new Date(coursework.due_at) : startsAt;
  const was = utcToZoned(from, tz);
  const start = zonedToUtc(date, was.time, tz);

  if (coursework) {
    if (!cls) return { start };
    const meetings = { ...cls, patterns: cls.class_patterns };
    const work = { ...coursework, due_at: start.toISOString() };
    const wasInClass = replacedMeetings(meetings, coursework, tz).length > 0;
    const slot = snapToMeeting(work, meetings, tz, true) ?? (wasInClass ? snapToMeeting(work, meetings, tz, false) : null);
    return slot ? { start: new Date(slot.due_at), minutes: slot.duration_minutes ?? undefined } : { start };
  }

  if (!endsAt || !isAllDay(startsAt, endsAt, tz)) return { start };
  const oldEnd = utcToZoned(endsAt, tz);
  const end = zonedToUtc(addDays(date, daysBetween(was.date, oldEnd.date)), oldEnd.time, tz);
  const minutes = (end.getTime() - start.getTime()) / 60_000;
  return minutes === (endsAt.getTime() - startsAt.getTime()) / 60_000 ? { start } : { start, minutes };
}

export function placeItem(data: CalendarData, item: CalendarItem, { start, minutes, edited }: Shown): CalendarData {
  const at = start?.toISOString();
  return item.type === 'event'
    ? { ...data, events: data.events.map((e) => (e.id === item.itemId ? { ...e, starts_at: at ?? e.starts_at, duration_minutes: minutes ?? e.duration_minutes, is_edited: edited } : e)) }
    : { ...data, coursework: data.coursework.map((c) => (c.id === item.itemId ? { ...c, due_at: at ?? c.due_at, duration_minutes: minutes === undefined ? c.duration_minutes : minutes, is_edited: edited } : c)) };
}
