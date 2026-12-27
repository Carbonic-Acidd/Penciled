import type { Tables } from '../../../shared/database.types';
import { completionSet, isOccurrenceCompleted } from '../../../shared/completion';
import { classOccurrences, completionDate, eventOccurrences, type Occurrence } from '../../../shared/recurrence';
import { replacedMeetings, slotSpan } from '../../../shared/replace-class';
import { addDays, utcToZoned, zonedToUtc } from '../../../shared/time';

export type ItemType = 'class' | 'event' | 'assignment' | 'quiz' | 'exam' | 'project';
export const ITEM_TYPES: ItemType[] = ['class', 'assignment', 'quiz', 'exam', 'project', 'event'];

export type ClassWithPatterns = Tables<'classes'> & { class_patterns: Tables<'class_patterns'>[] };

export type CalendarData = {
  classes: ClassWithPatterns[];
  events: Tables<'events'>[];
  coursework: Tables<'coursework'>[];
  completions: Tables<'occurrence_completions'>[];
};

export type CalendarItem = {
  key: string;
  type: ItemType;
  itemId: string;
  title: string;
  color: string;
  date: string;
  /** Class meetings: local start time "HH:MM" (with `date`, the meeting's completion key). */
  time?: string;
  startsAt: Date;
  /** null for due-time markers (assignments, quizzes, projects), unless a quiz takes a class meeting's place. */
  endsAt: Date | null;
  isMarker: boolean;
  isCompleted: boolean;
  location: string | null;
  cls?: ClassWithPatterns;
  event?: Tables<'events'>;
  coursework?: Tables<'coursework'>;
};

// Pencil yellow: anything added without a color is ours; gray is kept for done.
export const DEFAULT_COLOR = '#fcd056';

export function buildItems(data: CalendarData, from: string, to: string, tz: string, hidden: string[] = []): CalendarItem[] {
  const done = completionSet(data.completions);
  const classById = new Map(data.classes.map((c) => [c.id, c]));
  const items: CalendarItem[] = [];

  // An exam or quiz in a class meeting takes its place (even when done, or when exams are filtered out):
  // the meeting isn't drawn and the exam or quiz fills its slot.
  const slotOf = new Map<string, Occurrence>();
  const replaced = new Set<string>();
  for (const cw of data.coursework) {
    const cls = classById.get(cw.class_id);
    const meetings = cls ? replacedMeetings({ ...cls, patterns: cls.class_patterns }, cw, tz) : [];
    if (!meetings.length) continue;
    slotOf.set(cw.id, slotSpan(meetings)!);
    for (const m of meetings) replaced.add(`${cw.class_id}:${m.startsAt.toISOString()}`);
  }

  for (const cls of data.classes) {
    for (const o of classOccurrences({ ...cls, patterns: cls.class_patterns }, from, to, tz)) {
      if (replaced.has(`${cls.id}:${o.startsAt.toISOString()}`)) continue;
      items.push({
        key: `class:${cls.id}:${o.startsAt.toISOString()}`,
        type: 'class',
        itemId: cls.id,
        title: cls.name,
        color: cls.color,
        date: o.date,
        time: o.time,
        startsAt: o.startsAt,
        endsAt: o.endsAt,
        isMarker: false,
        isCompleted: isOccurrenceCompleted({ source: 'class' }, cls.id, o.date, done, o.time),
        location: o.location || cls.location,
        cls,
      });
    }
  }

  for (const ev of data.events) {
    const days = new Set<string>();
    for (const o of eventOccurrences(ev, from, to, tz)) {
      const key = `event:${ev.id}:${o.date}`;
      const again = days.has(o.date);
      days.add(o.date);
      items.push({
        key: again ? `${key}:${o.startsAt.toISOString()}` : key,
        type: 'event',
        itemId: ev.id,
        title: ev.title,
        color: ev.color ?? DEFAULT_COLOR,
        date: o.date,
        startsAt: o.startsAt,
        endsAt: o.endsAt,
        isMarker: false,
        isCompleted: isOccurrenceCompleted({ source: 'event', repeat: ev.repeat, is_completed: ev.is_completed }, ev.id, completionDate(ev, o), done),
        location: ev.location,
        event: ev,
      });
    }
  }

  for (const cw of data.coursework) {
    const due = new Date(cw.due_at);
    const date = utcToZoned(due, tz).date;
    if (date < from || date > to) continue;
    const cls = classById.get(cw.class_id);
    const slot = slotOf.get(cw.id);
    const isMarker = cw.kind !== 'exam' && !slot;
    // Coursework never runs past midnight: an exam "due" 11:59pm ends with its day.
    const dayEnd = zonedToUtc(addDays(date, 1), '00:00', tz).getTime();
    items.push({
      key: `coursework:${cw.id}`,
      type: cw.kind as ItemType,
      itemId: cw.id,
      title: cw.title,
      color: cls?.color ?? DEFAULT_COLOR,
      date,
      startsAt: slot?.startsAt ?? due,
      endsAt: slot?.endsAt ?? (isMarker ? null : new Date(Math.min(due.getTime() + (cw.duration_minutes ?? 60) * 60_000, dayEnd))),
      isMarker,
      isCompleted: cw.is_completed,
      location: slot ? slot.location || cls?.location || null : null,
      cls,
      coursework: cw,
    });
  }

  return items.filter((i) => !hidden.includes(i.type)).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.title.localeCompare(b.title) || a.key.localeCompare(b.key));
}

export function shiftDays(item: CalendarItem, days: number, tz: string): CalendarItem {
  const { date, time } = utcToZoned(item.startsAt, tz);
  const to = addDays(date, days);
  const startsAt = zonedToUtc(to, time, tz);
  return { ...item, date: to, startsAt, endsAt: item.endsAt && new Date(startsAt.getTime() + item.endsAt.getTime() - item.startsAt.getTime()) };
}

export type Place = { start: Date; edited: boolean };

export function placeItem(data: CalendarData, item: CalendarItem, { start, edited }: Place): CalendarData {
  const at = start.toISOString();
  return item.type === 'event'
    ? { ...data, events: data.events.map((e) => (e.id === item.itemId ? { ...e, starts_at: at, is_edited: edited } : e)) }
    : { ...data, coursework: data.coursework.map((c) => (c.id === item.itemId ? { ...c, due_at: at, is_edited: edited } : c)) };
}

/** Local dates an item covers within [from, to]; multi-day events appear on each day. */
export function itemDates(item: CalendarItem, from: string, to: string, tz: string): string[] {
  const last = item.endsAt ? utcToZoned(new Date(item.endsAt.getTime() - 1), tz).date : item.date;
  const out: string[] = [];
  for (let d = item.date < from ? from : item.date; d <= last && d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Group items by each local date they cover. */
export function groupByDate(items: CalendarItem[], from: string, to: string, tz: string): Map<string, CalendarItem[]> {
  const map = new Map<string, CalendarItem[]>();
  for (const item of items) {
    for (const d of itemDates(item, from, to, tz)) {
      if (!map.has(d)) map.set(d, []);
      map.get(d)!.push(item);
    }
  }
  return map;
}

export function isAllDay(start: Date, end: Date | null, tz: string): boolean {
  if (!end) return false;
  const s = utcToZoned(start, tz);
  const e = utcToZoned(end, tz);
  return `${addDays(s.date, 1)} ${s.time}` <= `${e.date} ${e.time}`;
}
