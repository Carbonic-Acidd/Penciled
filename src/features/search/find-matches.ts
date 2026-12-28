import { completionKey, completionSet } from '../../../shared/completion';
import type { Tables } from '../../../shared/database.types';
import { classOccurrences, completionDate, eventOccurrences, type Occurrence, type RecurringClass } from '../../../shared/recurrence';
import { replacedMeetings, slotSpan } from '../../../shared/replace-class';
import { addDays, todayIn, utcToZoned, zonedToUtc } from '../../../shared/time';
import { formatDate, formatTime } from '../../lib/format';

type ClassRow = Pick<Tables<'classes'>, 'id' | 'name' | 'location' | 'color' | 'start_date' | 'end_date'>
  & { class_patterns: Pick<Tables<'class_patterns'>, 'kind' | 'weekdays' | 'start_time' | 'end_time' | 'location'>[] };
type CourseworkRow = Pick<Tables<'coursework'>, 'id' | 'class_id' | 'kind' | 'title' | 'due_at' | 'duration_minutes' | 'details' | 'is_completed'>;
type EventRow = Pick<Tables<'events'>, 'id' | 'title' | 'starts_at' | 'duration_minutes' | 'repeat' | 'weekdays' | 'repeat_until' | 'timezone' | 'color' | 'location' | 'notes' | 'is_completed'>;

export type FindData = {
  classes: ClassRow[];
  coursework: CourseworkRow[];
  events: EventRow[];
  completions: { event_id: string | null; occurrence_date: string }[];
};

export type Entry = {
  id: string;
  key: string;
  href: string;
  title: string;
  detail: string;
  color: string;
  done: boolean;
  at: number;
  past: boolean;
  text: string;
  tail: string;
  hidden: string[];
};

const EXAM_MINUTES = 60;
const joined = (parts: (string | null | undefined)[]) => parts.filter(Boolean).join(', ');
export const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[‘’]/g, "'").toLowerCase();
const searchable = (parts: (string | null | undefined)[]) => fold(parts.filter(Boolean).join('\n'));
const present = (parts: (string | null | undefined)[]) => parts.flatMap((part) => (part ? [part] : []));
export const startsWord = (text: string, i: number) => i === 0 || !/[\p{L}\p{N}]/u.test(text[i - 1]);

function nextOrLast(event: EventRow, now: Date, tz: string): { occurrence: Occurrence | undefined; ended: boolean } {
  const first = utcToZoned(new Date(event.starts_at), tz).date;
  const today = todayIn(tz, now);
  const from = first > today ? first : today;
  const next = eventOccurrences(event, from, addDays(from, 7), tz).find((o) => o.endsAt > now);
  if (next || !event.repeat_until) return { occurrence: next, ended: false };
  return { occurrence: eventOccurrences(event, addDays(event.repeat_until, -8), addDays(event.repeat_until, 2), tz).at(-1), ended: true };
}

export function buildEntries(data: FindData, { tz, now, view }: { tz: string; now: Date; view: string }): Entry[] {
  const today = todayIn(tz, now);
  const day = (date: string) => formatDate(date, { weekday: 'short', month: 'short', day: 'numeric', ...(date.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) });
  const dayAndTime = (at: Date) => `${day(utcToZoned(at, tz).date)}, ${formatTime(at, tz)}`;
  const onCalendar = (key: string, date: string) => ({ key, href: `/?view=${view}&date=${date}&open=${key}` });

  const classById = new Map(data.classes.map((c) => [c.id, { ...c, patterns: c.class_patterns }]));
  const done = completionSet(data.completions.map((c) => ({ ...c, class_id: null })));

  const classEntry = (cls: ClassRow & RecurringClass): Entry => {
    const from = cls.start_date > today ? cls.start_date : today;
    const next = classOccurrences(cls, from, addDays(from, 7), tz).find((o) => o.endsAt > now);
    const past = cls.end_date < today;
    const room = next?.location || cls.location;
    const rooms = [cls.location, ...cls.patterns.map((p) => p.location)];
    return {
      id: cls.id,
      key: `class:${cls.id}`,
      href: `/classes/${cls.id}`,
      title: cls.name,
      detail: joined([next ? `Next ${dayAndTime(next.startsAt)}` : `${past ? 'Ended' : 'Ends'} ${day(cls.end_date)}`, room]),
      tail: room ?? '',
      hidden: [...new Set(present(rooms))].filter((r) => r !== room),
      color: cls.color,
      done: false,
      at: (next?.startsAt ?? (past ? zonedToUtc(cls.end_date, '23:59', tz) : now)).getTime(),
      past,
      text: searchable([cls.name, cls.location, ...cls.patterns.map((p) => p.location)]),
    };
  };

  const courseworkEntry = (work: CourseworkRow): Entry => {
    const cls = classById.get(work.class_id);
    const due = new Date(work.due_at);
    const slot = cls && slotSpan(replacedMeetings(cls, work, tz));
    const at = slot?.startsAt ?? due;
    const isExam = work.kind === 'exam';
    const endsAt = slot?.endsAt ?? new Date(due.getTime() + (isExam ? work.duration_minutes ?? EXAM_MINUTES : 0) * 60_000);
    return {
      id: work.id,
      ...onCalendar(`coursework:${work.id}`, utcToZoned(due, tz).date),
      title: work.title,
      detail: joined([`${isExam || slot ? '' : 'Due '}${dayAndTime(at)}`, cls?.name]),
      tail: cls?.name ?? '',
      hidden: present([work.details]),
      color: cls?.color ?? 'var(--pencil)',
      done: work.is_completed,
      at: at.getTime(),
      past: endsAt < now,
      text: searchable([work.title, cls?.name, work.details]),
    };
  };

  const eventEntries = (event: EventRow): Entry[] => {
    const weekly = event.repeat === 'weekly';
    const startsAt = new Date(event.starts_at);
    const { occurrence, ended }: { occurrence?: Omit<Occurrence, 'itemId'>; ended: boolean } = weekly
      ? nextOrLast(event, now, tz)
      : { occurrence: { date: utcToZoned(startsAt, tz).date, startsAt, endsAt: new Date(startsAt.getTime() + event.duration_minutes * 60_000) }, ended: false };
    if (!occurrence) return [];
    return [{
      id: event.id,
      ...onCalendar(`event:${event.id}:${occurrence.date}`, occurrence.date),
      title: event.title,
      detail: joined([`${weekly ? (ended ? 'Ended ' : 'Next ') : ''}${dayAndTime(occurrence.startsAt)}`, event.location]),
      tail: event.location ?? '',
      hidden: present([event.notes]),
      color: event.color ?? 'var(--pencil)',
      done: weekly ? done.has(completionKey(event.id, completionDate(event, occurrence))) : event.is_completed,
      at: occurrence.startsAt.getTime(),
      past: occurrence.endsAt < now,
      text: searchable([event.title, event.location, event.notes]),
    }];
  };

  return [...[...classById.values()].map(classEntry), ...data.coursework.map(courseworkEntry), ...data.events.flatMap(eventEntries)];
}

type Hit = 'start' | 'inside' | null;

export function hit(text: string, word: string): Hit {
  let found: Hit = null;
  for (let i = text.indexOf(word); i !== -1; i = text.indexOf(word, i + 1)) {
    if (startsWord(text, i)) return 'start';
    found = 'inside';
  }
  return found;
}

export function matchEntries(entries: Entry[], query: string): Entry[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return entries
    .flatMap((entry) => {
      const hits = words.map((word) => hit(entry.text, word));
      return hits.includes(null) ? [] : [{ entry, inside: hits.includes('inside') }];
    })
    .sort((a, b) =>
      Number(a.inside) - Number(b.inside)
      || Number(a.entry.past) - Number(b.entry.past)
      || (a.entry.past ? b.entry.at - a.entry.at : a.entry.at - b.entry.at))
    .map(({ entry }) => entry);
}
