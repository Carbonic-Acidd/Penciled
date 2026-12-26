import { z } from 'zod';
import { eventOccurrences, type RecurringClass, type RecurringEvent } from './recurrence.js';
import { QUICK_ADD_KINDS } from './quick-add.js';
import type { CourseworkKind } from './coursework.js';
import { snapToMeeting } from './replace-class.js';
import { addDays, utcToZoned, zonedToUtc } from './time.js';

export const MAX_PHOTO_BYTES = 3_000_000;
export const MAX_PHOTO_ITEMS = 20;
export const MAX_WORDS = 200;
export const PHOTO_UNREADABLE = 'Couldn’t read that photo. Try again, or type it in.';
export const PHOTO_EMPTY = 'Couldn’t find any dates in that photo.';
export const PHOTO_TOO_BIG = 'That photo is too big.';

export const photoRequestSchema = z.object({ image: z.base64().min(1) });

export function photoBytes(base64: string): number {
  const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
  return (base64.length / 4) * 3 - padding;
}

const isRealDate = (date: string) => {
  const at = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === date;
};

const day = z.string().refine((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && isRealDate(d));
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const words = z.string().min(1).max(MAX_WORDS);

const photoItemSchema = z.object({
  kind: z.enum(QUICK_ADD_KINDS),
  title: words,
  date: day.nullable(),
  startTime: clock.nullable(),
  endTime: clock.nullable(),
  location: words.nullable(),
  classId: z.string().nullable(),
});
export type PhotoItem = z.infer<typeof photoItemSchema>;
export const photoDraftSchema = z.object({ items: z.array(photoItemSchema).max(MAX_PHOTO_ITEMS) });

const blank = z.string().nullish().transform((v) => v?.trim() || null);
const looseItemSchema = z.object({ kind: z.string(), title: z.string(), date: blank, startTime: blank, endTime: blank, location: blank, classId: blank });

const YEARS_TO_LEAP = 8;

function nextSuchDate(monthDay: string, today: string): string {
  const first = Number(today.slice(0, 4));
  const dates = Array.from({ length: YEARS_TO_LEAP + 1 }, (_, i) => `${first + i}-${monthDay}`);
  return dates.find((d) => d >= today && isRealDate(d)) ?? monthDay;
}

const padHour = (time: string | null) => (time && /^\d:\d{2}$/.test(time) ? `0${time}` : time);

function readEnd(end: string | null): string | null {
  const parsed = clock.safeParse(end === '24:00' ? '00:00' : padHour(end));
  return parsed.success ? parsed.data : null;
}

export function readPhotoItems(raw: unknown[], { today, classIds }: { today: string; classIds: string[] }): PhotoItem[] {
  return raw.flatMap((entry) => {
    const loose = looseItemSchema.safeParse(entry);
    if (!loose.success) return [];
    const { title, date, startTime, endTime, location, classId } = loose.data;
    const item = photoItemSchema.safeParse({
      ...loose.data,
      title: title.trim().slice(0, MAX_WORDS),
      date: date && /^\d{2}-\d{2}$/.test(date) ? nextSuchDate(date, today) : date,
      startTime: padHour(startTime),
      endTime: startTime ? readEnd(endTime) : null,
      location: location?.slice(0, MAX_WORDS) ?? null,
      classId: classId && classIds.includes(classId) ? classId : null,
    });
    return item.success ? [item.data] : [];
  }).slice(0, MAX_PHOTO_ITEMS);
}

export type PhotoClass = RecurringClass & { name: string; color: string };
export type PhotoContext = {
  tz: string;
  today: string;
  classes: PhotoClass[];
  events: (RecurringEvent & { title: string })[];
  coursework: { title: string; due_at: string }[];
};

export type PhotoWrite =
  | { table: 'events'; row: { title: string; starts_at: string; duration_minutes: number; location: string | null } }
  | { table: 'coursework'; row: { title: string; class_id: string; kind: CourseworkKind; due_at: string; duration_minutes: number | null; details: string | null } };

export type PhotoRow = {
  title: string;
  date: string | null;
  startTime: string | null;
  endTime: string | null;
  due: boolean;
  location: string | null;
  cls: { name: string; color: string } | null;
} & (
  | { state: 'blocked'; reason: 'No title' | 'No date found' | 'No time found' }
  | { state: 'ready'; note: 'Past date' | 'Already on your calendar' | 'Listed twice' | null; write: PhotoWrite }
);

const END_OF_DAY = '23:59';
const isThisCentury = (date: string) => date >= '2000-01-01' && date <= '2099-12-31';
const HOUR = 60;

const minutesBetween = (from: Date, to: Date) => (to.getTime() - from.getTime()) / 60_000;

function givenMinutes(date: string, start: string, end: string | null, tz: string): number | null {
  if (!end) return null;
  const nextDay = end === '00:00' || end < start;
  const minutes = minutesBetween(zonedToUtc(date, start, tz), zonedToUtc(nextDay ? addDays(date, 1) : date, end, tz));
  return minutes > 0 ? minutes : null;
}

const untilMidnight = (date: string, start: Date, tz: string) => minutesBetween(start, zonedToUtc(addDays(date, 1), '00:00', tz));

const sameThing = (title: string, date: string) => `${title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')} ${date}`;

function isOnCalendar(title: string, date: string, { events, coursework, tz }: PhotoContext): boolean {
  const wanted = sameThing(title, date);
  return coursework.some((w) => sameThing(w.title, utcToZoned(new Date(w.due_at), tz).date) === wanted)
    || events.some((e) => sameThing(e.title, date) === wanted && eventOccurrences(e, date, date, tz).some((o) => o.date === date));
}

function photoRow(item: PhotoItem, context: PhotoContext): PhotoRow {
  const { tz } = context;
  const { date, kind } = item;
  const title = item.title.trim();
  const location = item.location?.trim() || null;
  const givenEnd = item.startTime && item.endTime;
  const cls = kind === 'event' ? undefined : context.classes.find((c) => c.id === item.classId);
  const shown = { title, date, startTime: item.startTime, endTime: givenEnd, due: false, location, cls: cls ? { name: cls.name, color: cls.color } : null };
  if (!title) return { ...shown, state: 'blocked', reason: 'No title' };
  if (!date || !isThisCentury(date)) return { ...shown, date: null, state: 'blocked', reason: 'No date found' };
  if (kind === 'event' && !item.startTime) return { ...shown, state: 'blocked', reason: 'No time found' };

  const time = item.startTime ?? END_OF_DAY;
  const start = zonedToUtc(date, time, tz);
  const given = givenMinutes(date, time, givenEnd, tz);
  const note = date < context.today ? 'Past date' : isOnCalendar(title, date, context) ? 'Already on your calendar' : null;

  if (kind === 'event' || !cls) {
    const minutes = given ?? (kind === 'event' ? HOUR : Math.min(HOUR, untilMidnight(date, start, tz)));
    const endTime = given ? givenEnd : null;
    return { ...shown, startTime: time, endTime, state: 'ready', note, write: { table: 'events', row: { title, starts_at: start.toISOString(), duration_minutes: minutes, location } } };
  }

  const length = kind === 'exam' ? given : null;
  const slot = snapToMeeting({ kind, due_at: start.toISOString(), duration_minutes: length }, cls, tz, item.startTime !== null);
  const due = slot ? new Date(slot.due_at) : start;
  const minutes = slot ? slot.duration_minutes : length;
  const end = slot?.meeting.endsAt ?? (minutes ? new Date(due.getTime() + minutes * 60_000) : null);
  return {
    ...shown,
    startTime: utcToZoned(due, tz).time,
    endTime: end ? utcToZoned(end, tz).time : null,
    due: !end,
    state: 'ready',
    note,
    write: { table: 'coursework', row: { title, class_id: cls.id, kind, due_at: due.toISOString(), duration_minutes: minutes, details: location } },
  };
}

export function photoRows(items: PhotoItem[], context: PhotoContext): PhotoRow[] {
  const listed = new Set<string>();
  return items.map((item) => {
    const row = photoRow(item, context);
    if (row.state !== 'ready' || !row.date) return row;
    const key = `${sameThing(row.title, row.date)} ${item.startTime} ${item.kind === 'event' ? null : item.classId}`;
    const repeated = listed.has(key);
    listed.add(key);
    return repeated && !row.note ? { ...row, note: 'Listed twice' } : row;
  });
}
