import type { Tables } from '../../../shared/database.types';
import { completionSet, isOccurrenceCompleted } from '../../../shared/completion';
import { classOccurrences, eventOccurrences } from '../../../shared/recurrence';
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
  /** Local date the item starts on (completion key for recurring items). */
  date: string;
  /** Class meetings: local start time "HH:MM" (with `date`, the meeting's completion key). */
  time?: string;
  startsAt: Date;
  /** null for due-time markers (assignments, quizzes, projects). */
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

  for (const cls of data.classes) {
    for (const o of classOccurrences({ ...cls, patterns: cls.class_patterns }, from, to, tz)) {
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
    for (const o of eventOccurrences(ev, from, to, tz)) {
      items.push({
        key: `event:${ev.id}:${o.date}`,
        type: 'event',
        itemId: ev.id,
        title: ev.title,
        color: ev.color ?? DEFAULT_COLOR,
        date: o.date,
        startsAt: o.startsAt,
        endsAt: o.endsAt,
        isMarker: false,
        isCompleted: isOccurrenceCompleted({ source: 'event', repeat: ev.repeat, is_completed: ev.is_completed }, ev.id, o.date, done),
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
    const isMarker = cw.kind !== 'exam';
    // Coursework never runs past midnight: an exam "due" 11:59pm ends with its day.
    const dayEnd = zonedToUtc(addDays(date, 1), '00:00', tz).getTime();
    items.push({
      key: `coursework:${cw.id}`,
      type: cw.kind as ItemType,
      itemId: cw.id,
      title: cw.title,
      color: cls?.color ?? DEFAULT_COLOR,
      date,
      startsAt: due,
      endsAt: isMarker ? null : new Date(Math.min(due.getTime() + (cw.duration_minutes ?? 60) * 60_000, dayEnd)),
      isMarker,
      isCompleted: cw.is_completed,
      location: null,
      cls,
      coursework: cw,
    });
  }

  return items.filter((i) => !hidden.includes(i.type)).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());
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
