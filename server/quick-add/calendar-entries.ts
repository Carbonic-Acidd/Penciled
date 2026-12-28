import { isTest } from '../../shared/coursework.js';
import type { AnswerItem } from '../../shared/quick-add.js';
import { classOccurrences, eventOccurrences } from '../../shared/recurrence.js';
import { replacedMeetings, replacesMeeting, slotSpan } from '../../shared/replace-class.js';
import { addDays, dateRange, daysBetween, utcToZoned, weekdayOf, zonedToUtc } from '../../shared/time.js';
import { DAYS, type SnapClass, type Snapshot } from './context.js';
import { clockLabel, clockRange } from './asked-time.js';
import { shortName } from './plan-done.js';

export type Entry = {
  key: string;
  type: AnswerItem['type'];
  kind: string;
  id: string;
  title: string;
  shortTitle: string;
  classId: string | null;
  date: string;
  startsAt: Date;
  endsAt: Date;
  isDue: boolean;
  isDone: boolean;
  location: string | null;
  color: string | null;
};

const EXAM_MINUTES = 60;
export const isTimed = (entry: Entry) => !entry.isDue;
export const inOrder = (a: Entry, b: Entry) => a.startsAt.getTime() - b.startsAt.getTime() || a.title.localeCompare(b.title);

function classEntries(cls: SnapClass, from: string, to: string, snap: Snapshot): Entry[] {
  const tests = snap.coursework.filter((w) => w.class_id === cls.id && isTest(w.kind)).map((w) => ({ ...w, duration_minutes: w.duration_minutes ?? null }));
  const marks = snap.completions.filter((x) => x.class_id === cls.id);
  return classOccurrences(cls, from, to, snap.tz)
    .filter((o) => !tests.some((w) => replacesMeeting(w, cls.id, o)))
    .map((o) => ({
      key: `class:${cls.id}:${o.startsAt.toISOString()}`, type: 'class', kind: 'class', id: cls.id, title: cls.name, shortTitle: shortName(cls.name), classId: cls.id,
      date: o.date, startsAt: o.startsAt, endsAt: o.endsAt, isDue: false,
      isDone: marks.some((x) => x.occurrence_date === o.date && (!x.occurrence_time || x.occurrence_time.slice(0, 5) === o.time)),
      location: o.location || cls.location || null, color: cls.color,
    }));
}

export function entriesBetween(from: string, to: string, snap: Snapshot): Entry[] {
  const { tz } = snap;
  const classes = snap.allClasses.flatMap((cls) => classEntries(cls, from, to, snap));
  const events = snap.events.flatMap((e) => eventOccurrences(e, from, to, tz).map((o): Entry => ({
    key: `event:${e.id}:${o.date}`, type: 'event', kind: 'event', id: e.id, title: e.title, shortTitle: e.title, classId: null,
    date: o.date, startsAt: o.startsAt, endsAt: o.endsAt, isDue: false,
    isDone: e.repeat === 'weekly' ? snap.completions.some((x) => x.event_id === e.id && x.occurrence_date === o.date) : e.is_completed,
    location: e.location, color: e.color,
  })));
  const work = snap.coursework.flatMap((w): Entry[] => {
    const due = new Date(w.due_at);
    const { date } = utcToZoned(due, tz);
    if (date < from || date > to) return [];
    const cls = snap.allClasses.find((c) => c.id === w.class_id);
    const slot = cls ? slotSpan(replacedMeetings(cls, { ...w, duration_minutes: w.duration_minutes ?? null }, tz)) : undefined;
    const isDue = w.kind !== 'exam' && !slot;
    const midnight = zonedToUtc(addDays(date, 1), '00:00', tz).getTime();
    return [{
      key: `coursework:${w.id}`, type: 'coursework', kind: w.kind, id: w.id, title: w.title, shortTitle: w.title, classId: w.class_id,
      date, startsAt: slot?.startsAt ?? due, endsAt: slot?.endsAt ?? (isDue ? due : new Date(Math.min(due.getTime() + (w.duration_minutes ?? EXAM_MINUTES) * 60_000, midnight))),
      isDue, isDone: w.is_completed, location: slot ? slot.location || cls?.location || null : null, color: cls?.color ?? null,
    }];
  });
  return [...classes, ...events, ...work].sort(inOrder);
}

export function daysOf(entry: Entry, tz: string): string[] {
  const last = entry.isDue ? entry.date : utcToZoned(new Date(Math.max(entry.endsAt.getTime() - 1, entry.startsAt.getTime())), tz).date;
  return dateRange(entry.date, last);
}

const minutesOf = (at: Date, tz: string) => {
  const { time } = utcToZoned(at, tz);
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
};
const isAllDay = (entry: Entry, date: string, tz: string) =>
  entry.startsAt <= zonedToUtc(date, '00:00', tz) && entry.endsAt >= zonedToUtc(addDays(date, 1), '00:00', tz);

export const startLabel = (entry: Entry, tz: string) => clockLabel(minutesOf(entry.startsAt, tz));

export function timeOf(entry: Entry, date: string, tz: string): string {
  if (isAllDay(entry, date, tz)) return 'all day';
  if (entry.date < date) return `until ${clockLabel(minutesOf(entry.endsAt, tz))}`;
  return startLabel(entry, tz);
}

export function wholeTimeOf(entry: Entry, date: string, tz: string): string {
  const isOneDay = !entry.isDue && daysBetween(entry.date, utcToZoned(entry.endsAt, tz).date) <= 1 && entry.endsAt.getTime() - entry.startsAt.getTime() < 86_400_000 && entry.date === date;
  return isOneDay && !isAllDay(entry, date, tz) ? clockRange(minutesOf(entry.startsAt, tz), minutesOf(entry.endsAt, tz)) : timeOf(entry, date, tz);
}

function endLabel(entry: Entry, tz: string): string {
  const end = utcToZoned(entry.endsAt, tz).date;
  const isLater = entry.endsAt.getTime() - entry.startsAt.getTime() >= 86_400_000;
  return `${isLater ? `${DAYS[weekdayOf(end)]} ` : ''}${clockLabel(minutesOf(entry.endsAt, tz))}`;
}

const KINDS: Record<string, string> = { assignment: 'Assignment due', quiz: 'Quiz due', project: 'Project due' };

export function answerItem(entry: Entry, date: string, snap: Snapshot): AnswerItem {
  const { tz } = snap;
  const time = timeOf(entry, date, tz);
  const cls = entry.type === 'coursework' ? snap.allClasses.find((c) => c.id === entry.classId) : undefined;
  const until = !entry.isDue && entry.date === date && entry.endsAt > entry.startsAt ? `until ${endLabel(entry, tz)}` : '';
  const detail = (entry.isDue ? [KINDS[entry.kind], cls && shortName(cls.name)] : [until, cls && shortName(cls.name), entry.location]).filter(Boolean).join(', ');
  return {
    type: entry.type, id: entry.id, title: entry.title, time: time.charAt(0).toUpperCase() + time.slice(1), detail,
    color: entry.color, isDone: entry.isDone, url: `/?view=day&date=${date}&open=${entry.key}`,
  };
}
