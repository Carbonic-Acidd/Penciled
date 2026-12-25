import { isTest } from '../../shared/coursework.js';
import type { Tables } from '../../shared/database.types.js';
import type { RecurringClass, WeeklyPattern } from '../../shared/recurrence.js';
import { replacedMeetings, slotSpan } from '../../shared/replace-class.js';
import { addDays, formatWallTime, todayIn, utcToZoned, zonedToUtc } from '../../shared/time.js';
import { shortName } from '../quick-add/plan-done.js';
import { clip } from '../quick-add/summary.js';
import type { PushMessage } from './sender.js';

export type DueWork = Pick<Tables<'coursework'>, 'id' | 'title' | 'kind' | 'due_at' | 'duration_minutes' | 'class_id'> & {
  classes: Omit<RecurringClass, 'patterns'> & { name: string; class_patterns: WeeklyPattern[] };
};

const NAME = 30;
const LISTED = 3;
const FIRST_HOUR = 12;
const LAST_HOUR = 21;

const hourIn = (tz: string, now: Date) => Number(utcToZoned(now, tz).time.slice(0, 2));
export const isGoodHour = (tz: string, now: Date) => hourIn(tz, now) >= FIRST_HOUR && hourIn(tz, now) <= LAST_HOUR;

const rank = ({ kind }: DueWork) => (kind === 'exam' ? 0 : isTest(kind) ? 1 : 2);

function timeOnCalendar(work: DueWork, tz: string): Date {
  const slot = slotSpan(replacedMeetings({ ...work.classes, patterns: work.classes.class_patterns }, work, tz));
  return slot?.startsAt ?? new Date(work.due_at);
}

function listed(phrases: string[]): string {
  const more = phrases.length - LISTED;
  const shown = more > 0 ? [...phrases.slice(0, LISTED), `${more} more`] : phrases;
  return shown.length > 1 ? `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}` : shown[0];
}

export function dueTomorrowMessage(work: DueWork[], tz: string, now: Date): PushMessage | null {
  const tomorrow = addDays(todayIn(tz, now), 1);
  const due = work
    .filter((w) => utcToZoned(new Date(w.due_at), tz).date === tomorrow)
    .map((w) => ({ ...w, at: timeOnCalendar(w, tz) }))
    .sort((a, b) => rank(a) - rank(b) || a.at.getTime() - b.at.getTime());
  if (!due.length) return null;

  const [lead, ...others] = due;
  const phrase = (w: (typeof due)[number], className = '') => `${clip(w.title, NAME)}${className} at ${formatWallTime(utcToZoned(w.at, tz).time)}`;
  const sharesTitle = (w: DueWork) => due.some((d) => d.id !== w.id && d.title === w.title);
  const also = others.map((w) => phrase(w, sharesTitle(w) ? ` (${clip(shortName(w.classes.name), NAME)})` : ''));
  const day = `/?view=day&date=${tomorrow}`;
  return {
    title: `${isTest(lead.kind) ? 'Tomorrow' : 'Due tomorrow'}: ${phrase(lead)}`,
    body: [lead.classes.name, ...(also.length ? [`Also ${listed(also)}`] : [])].join('\n'),
    url: others.length ? day : `${day}&open=coursework:${lead.id}`,
    tag: `due-${tomorrow}`,
    ttlSeconds: Math.floor((zonedToUtc(tomorrow, '00:00', tz).getTime() - now.getTime()) / 1000),
  };
}
