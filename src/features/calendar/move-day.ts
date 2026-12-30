import { addDays, daysBetween, utcToZoned, zonedToUtc } from '../../../shared/time';
import { movedWork, type Place } from '../../lib/move-work';
import { isAllDay, type CalendarData, type CalendarItem } from './build-items';

export type Placement = Place & { edited: boolean };

export const canMove = (item: CalendarItem) => item.type !== 'class' && item.event?.repeat !== 'weekly';

export function movedTo({ coursework, cls, startsAt, endsAt }: CalendarItem, date: string, tz: string): Place {
  if (coursework) return movedWork(coursework, cls, date, tz);
  const was = utcToZoned(startsAt, tz);
  const start = zonedToUtc(date, was.time, tz);

  if (!endsAt || !isAllDay(startsAt, endsAt, tz)) return { start };
  const oldEnd = utcToZoned(endsAt, tz);
  const end = zonedToUtc(addDays(date, daysBetween(was.date, oldEnd.date)), oldEnd.time, tz);
  const minutes = (end.getTime() - start.getTime()) / 60_000;
  return minutes === (endsAt.getTime() - startsAt.getTime()) / 60_000 ? { start } : { start, minutes };
}

export function placeItem(data: CalendarData, item: CalendarItem, { start, minutes, edited }: Placement): CalendarData {
  const at = start.toISOString();
  return item.type === 'event'
    ? { ...data, events: data.events.map((e) => (e.id === item.itemId ? { ...e, starts_at: at, duration_minutes: minutes ?? e.duration_minutes, is_edited: edited } : e)) }
    : { ...data, coursework: data.coursework.map((c) => (c.id === item.itemId ? { ...c, due_at: at, duration_minutes: minutes === undefined ? c.duration_minutes : minutes, is_edited: edited } : c)) };
}
