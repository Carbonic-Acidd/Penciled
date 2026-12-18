import { classOccurrences, type Occurrence, type RecurringClass } from './recurrence.js';
import { utcToZoned } from './time.js';

// An exam or quiz held in a class meeting takes that meeting's place: the class isn't shown that day and the
// exam or quiz fills the meeting's slot. Nothing is stored for this; delete or move the exam and the class is back.

export type ClassWork = { class_id: string; kind: string; due_at: string; duration_minutes: number | null };

const isTest = (kind: string) => kind === 'exam' || kind === 'quiz';
/** Same default length the calendar and the ICS feed give an exam without one. */
const EXAM_MINUTES = 60;

/**
 * Whether `cw` takes the place of this meeting of class `classId`: an exam or quiz of that class whose time falls in it.
 * An exam counts if its block overlaps the meeting; a quiz (no length) if it's due during it.
 */
export function replacesMeeting(cw: ClassWork, classId: string, meeting: Pick<Occurrence, 'startsAt' | 'endsAt'>): boolean {
  if (cw.class_id !== classId || !isTest(cw.kind)) return false;
  const start = Date.parse(cw.due_at);
  const [from, to] = [meeting.startsAt.getTime(), meeting.endsAt.getTime()];
  if (cw.kind === 'quiz') return start >= from && start < to;
  return start < to && start + (cw.duration_minutes ?? EXAM_MINUTES) * 60_000 > from;
}

/** Each of the class's meetings on the local date of `cw` that `cw` takes the place of (usually zero or one), in time order. */
export function replacedMeetings(cls: RecurringClass, cw: ClassWork, tz: string): Occurrence[] {
  if (cw.class_id !== cls.id || !isTest(cw.kind)) return [];
  const date = utcToZoned(new Date(cw.due_at), tz).date;
  return classOccurrences(cls, date, date, tz).filter((o) => replacesMeeting(cw, cls.id, o));
}

/**
 * Where an imported or quick-added exam or quiz goes when the class meets that day: the meeting's start, and for an
 * exam its length, whatever time or length it came with ("quiz, 15 minutes" still takes the whole class).
 * `keepTime`: the time was really given (not a default), so a time outside every meeting (an evening midterm) stays.
 * Returns null when nothing changes: not an exam or quiz, or no meeting that day (a final in exam week).
 */
export function snapToMeeting(
  cw: Omit<ClassWork, 'class_id'>,
  cls: RecurringClass,
  tz: string,
  keepTime: boolean,
): { due_at: string; duration_minutes: number | null; meeting: Occurrence } | null {
  if (!isTest(cw.kind)) return null;
  const date = utcToZoned(new Date(cw.due_at), tz).date;
  const meetings = classOccurrences(cls, date, date, tz);
  const hit = meetings.find((o) => replacesMeeting({ ...cw, class_id: cls.id }, cls.id, o));
  const meeting = hit ?? (keepTime ? undefined : meetings[0]);
  if (!meeting) return null;
  const minutes = (meeting.endsAt.getTime() - meeting.startsAt.getTime()) / 60_000;
  return { due_at: meeting.startsAt.toISOString(), duration_minutes: cw.kind === 'exam' ? minutes : null, meeting };
}

/**
 * Whether an imported exam or quiz keeps a time outside class when approved. Canvas's time is a due time, never a start
 * time, so it never does; a syllabus's does when the syllabus stated one. Items queued before `time_stated` existed
 * count as stated unless they're at the old 9am default.
 */
export function importKeepsTime(source: string | null, payload: { due_at?: unknown; time_stated?: unknown }, tz: string): boolean {
  if (source !== 'syllabus') return false;
  if (typeof payload.time_stated === 'boolean') return payload.time_stated;
  return typeof payload.due_at === 'string' && utcToZoned(new Date(payload.due_at), tz).time !== '09:00';
}

/**
 * Whether a review edit set a different time of day. The editor sends the whole payload back, unchanged time included,
 * and moving only the date keeps Canvas's due time, which still isn't a start time.
 */
export function timeChanged(before: unknown, after: unknown, tz: string): boolean {
  if (typeof after !== 'string' || typeof before !== 'string') return false;
  return utcToZoned(new Date(after), tz).time !== utcToZoned(new Date(before), tz).time;
}

/** The slot an exam or quiz fills: from the first meeting it takes to the end of the last (a lecture and the lab after it). */
export function slotSpan(meetings: Occurrence[]): Occurrence | undefined {
  if (!meetings.length) return undefined;
  return { ...meetings[0], endsAt: new Date(Math.max(...meetings.map((m) => m.endsAt.getTime()))) };
}
