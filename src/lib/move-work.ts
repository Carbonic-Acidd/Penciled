import type { Tables } from '../../shared/database.types';
import { replacedMeetings, snapToMeeting } from '../../shared/replace-class';
import { addDays, utcToZoned, weekdayOf, zonedToUtc } from '../../shared/time';
import { formatDate, formatTime } from './format';

export const DAYS_SHOWN = 14;

export type Place = { start: Date; minutes?: number | null };
type ClassHours = Pick<Tables<'classes'>, 'id' | 'start_date' | 'end_date'> & { class_patterns: Tables<'class_patterns'>[] };
type Work = Pick<Tables<'coursework'>, 'class_id' | 'kind' | 'due_at' | 'duration_minutes'>;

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

export function movedWork(work: Work, cls: ClassHours | undefined, date: string, tz: string): Place {
  const start = zonedToUtc(date, utcToZoned(new Date(work.due_at), tz).time, tz);
  if (!cls) return { start };
  const meetings = { ...cls, patterns: cls.class_patterns };
  const moved = { ...work, due_at: start.toISOString() };
  const wasInClass = replacedMeetings(meetings, work, tz).length > 0;
  const slot = snapToMeeting(moved, meetings, tz, true) ?? (wasInClass ? snapToMeeting(moved, meetings, tz, false) : null);
  return slot ? { start: new Date(slot.due_at), minutes: slot.duration_minutes ?? undefined } : { start };
}
