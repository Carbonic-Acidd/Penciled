import { isTest } from '../../../shared/coursework';
import type { Tables } from '../../../shared/database.types';
import { todayIn, utcToZoned } from '../../../shared/time';
import { formatDate, formatTime } from '../../lib/format';
import { buildItems, DEFAULT_COLOR, isAllDay, type CalendarData } from './build-items';

type Work = Tables<'coursework'>;

export const canPlan = (work: Pick<Work, 'is_completed' | 'due_at'>, now = new Date()) => !work.is_completed && new Date(work.due_at) > now;

export const sessionTitle = (work: Pick<Work, 'kind' | 'title'>) => `${isTest(work.kind) ? 'Study for' : 'Work on'} ${work.title}`;

export const startingMinutes = (kind: string) => (kind === 'exam' || kind === 'project' ? 360 : 120);

export function sessionLabel(startsAt: Date, endsAt: Date, tz: string): string {
  const day = formatDate(utcToZoned(startsAt, tz).date).replace(',', '');
  const from = formatTime(startsAt, tz);
  const to = formatTime(endsAt, tz);
  return `${day}, ${from.slice(-2) === to.slice(-2) ? from.slice(0, -2) : from} to ${to}`;
}

export function planInputs(data: CalendarData, work: Work, now: Date, tz: string) {
  const due = new Date(work.due_at);
  const items = buildItems(data, todayIn(tz, now), utcToZoned(due, tz).date, tz);
  const title = sessionTitle(work);
  const own = items.find((i) => i.key === `coursework:${work.id}`);
  return {
    due: isTest(work.kind) && own ? own.startsAt : due,
    color: data.classes.find((c) => c.id === work.class_id)?.color ?? DEFAULT_COLOR,
    busy: items.flatMap((i) => (i.endsAt && !i.isCompleted && !isAllDay(i.startsAt, i.endsAt, tz) ? [{ startsAt: i.startsAt, endsAt: i.endsAt }] : [])),
    planned: data.events
      .filter((e) => e.title === title && e.repeat === 'once' && new Date(e.starts_at) > now)
      .reduce((sum, e) => sum + e.duration_minutes, 0),
  };
}
