import { z } from 'zod';
import { COURSEWORK_KINDS } from './coursework.js';
import type { Tables } from './database.types.js';
import { daysBetween } from './time.js';

export const MAX_COURSEWORK = 150;
export const MAX_PATTERNS = 20;
const MAX_TEXT = 200;
const MAX_EMAIL = 254;
const MAX_MINUTES = 7 * 24 * 60;
const MAX_SPAN_DAYS = 1100;
const MAX_LINK_CHARS = 100_000;
const MAX_JSON_BYTES = 200 * 1024;
const PATTERN_KINDS = ['meeting', 'office_hours'] as const;
const FIRST_MINUTE = Date.UTC(2000, 0, 1) / 60_000;
const LAST_MINUTE = Date.UTC(2101, 0, 1) / 60_000;
const UNPRINTABLE = /[\p{Cc}\p{Cs}]/u;

export type ShareInput = {
  cls: Pick<Tables<'classes'>, 'name' | 'teacher' | 'teacher_email' | 'location' | 'start_date' | 'end_date'> & {
    class_patterns: Pick<Tables<'class_patterns'>, 'kind' | 'weekdays' | 'start_time' | 'end_time' | 'location'>[];
  };
  semester: Pick<Tables<'semesters'>, 'name' | 'start_date' | 'end_date'>;
  coursework: Pick<Tables<'coursework'>, 'title' | 'kind' | 'due_at' | 'duration_minutes'>[];
};

const text = z.string().min(1).max(MAX_TEXT).refine((s) => !UNPRINTABLE.test(s) && s.trim().length > 0);
const email = z.email().max(MAX_EMAIL);
const date = z.iso.date().refine((d) => d >= '2000-01-01' && d <= '2100-12-31');
const time = z.iso.time({ precision: -1 });
const inOrder = (start: string, end: string) => end >= start && daysBetween(start, end) <= MAX_SPAN_DAYS;

const minuteOf = (instant: string) => Math.floor(Date.parse(instant) / 60_000);
const inRange = (minute: number) => minute >= FIRST_MINUTE && minute <= LAST_MINUTE;

const wirePattern = z
  .tuple([z.enum(PATTERN_KINDS), z.array(z.number().int().min(0).max(6)).min(1).max(7), time, time, text.nullable()])
  .refine(([, days, start, end]) => new Set(days).size === days.length && end > start);
const wireWork = z.tuple([
  text,
  z.enum(COURSEWORK_KINDS),
  z.number().int().refine(inRange),
  z.number().int().positive().max(MAX_MINUTES).nullable(),
]);
const wireSchema = z.strictObject({
  v: z.literal(1),
  c: z.tuple([text, text.nullable(), email.nullable(), text.nullable(), date, date]).refine(([, , , , start, end]) => inOrder(start, end)),
  s: z.tuple([text, date, date]).refine(([, start, end]) => inOrder(start, end)),
  p: z.array(wirePattern).max(MAX_PATTERNS),
  w: z.array(wireWork).max(MAX_COURSEWORK),
});
type Wire = z.infer<typeof wireSchema>;

const sharedOf = ({ c: [name, teacher, teacherEmail, location, startDate, endDate], s, p, w }: Wire) => ({
  name, teacher, teacherEmail, location, startDate, endDate,
  semester: { name: s[0], startDate: s[1], endDate: s[2] },
  patterns: p.map(([kind, weekdays, startTime, endTime, room]) => ({ kind, weekdays, startTime, endTime, location: room })),
  coursework: w.map(([title, kind, minute, minutes]) => ({ title, kind, dueAt: new Date(minute * 60_000).toISOString(), minutes })),
});
export type SharedClass = ReturnType<typeof sharedOf>;

function clean(value: string | null): string | null {
  const words = (value ?? '').replace(/[\p{Cc}\p{Cs}\s]+/gu, ' ').trim();
  let cut = '';
  for (const char of words) {
    if (cut.length + char.length > MAX_TEXT) break;
    cut += char;
  }
  return cut.trim() || null;
}

function wireOf({ cls, semester, coursework }: ShareInput): Wire {
  const teacherEmail = email.safeParse(cls.teacher_email?.trim());
  return {
    v: 1,
    c: [clean(cls.name) ?? 'Class', clean(cls.teacher), teacherEmail.success ? teacherEmail.data : null, clean(cls.location), cls.start_date, cls.end_date],
    s: [clean(semester.name) ?? 'Semester', semester.start_date, semester.end_date],
    p: cls.class_patterns.slice(0, MAX_PATTERNS).map((p) => [
      p.kind === 'office_hours' ? 'office_hours' : 'meeting', p.weekdays, p.start_time.slice(0, 5), p.end_time.slice(0, 5), clean(p.location),
    ]),
    w: coursework
      .filter((w) => inRange(minuteOf(w.due_at)))
      .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))
      .slice(-MAX_COURSEWORK)
      .map((w) => [
        clean(w.title) ?? 'Coursework',
        COURSEWORK_KINDS.find((k) => k === w.kind) ?? 'assignment',
        minuteOf(w.due_at),
        w.duration_minutes && w.duration_minutes <= MAX_MINUTES ? w.duration_minutes : null,
      ]),
  };
}

export const payloadOf = (input: ShareInput): SharedClass => sharedOf(wireOf(input));

async function pipe(bytes: Uint8Array<ArrayBuffer>, through: CompressionStream | DecompressionStream, limit: number): Promise<Uint8Array | null> {
  const reader = new Blob([bytes]).stream().pipeThrough(through).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    size += next.value.length;
    if (size > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(next.value);
  }
  const all = new Uint8Array(size);
  chunks.reduce((at, chunk) => (all.set(chunk, at), at + chunk.length), 0);
  return all;
}

export async function packClass(input: ShareInput): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(wireSchema.parse(wireOf(input))));
  const packed = await pipe(json, new CompressionStream('deflate-raw'), Infinity);
  return btoa(Array.from(packed!, (byte) => String.fromCharCode(byte)).join('')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function unpackClass(link: string): Promise<SharedClass | null> {
  if (link.length > MAX_LINK_CHARS || !/^[\w-]+$/.test(link)) return null;
  try {
    const packed = Uint8Array.from(atob(link.replace(/-/g, '+').replace(/_/g, '/')), (char) => char.charCodeAt(0));
    const json = await pipe(packed, new DecompressionStream('deflate-raw'), MAX_JSON_BYTES);
    if (!json) return null;
    const wire = wireSchema.safeParse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json)));
    return wire.success ? sharedOf(wire.data) : null;
  } catch {
    return null;
  }
}

type Dated = { id: string; start_date: string; end_date: string };

export function pickSemester(semesters: Dated[], cls: Pick<SharedClass, 'startDate' | 'endDate'>): string | null {
  const shared = (s: Dated) => daysBetween(s.start_date > cls.startDate ? s.start_date : cls.startDate, s.end_date < cls.endDate ? s.end_date : cls.endDate) + 1;
  const [best] = semesters.filter((s) => shared(s) > 0).sort((a, b) => shared(b) - shared(a));
  return best?.id ?? null;
}

const nameKey = (name: string) => name.replace(/\s+/g, ' ').trim().toLowerCase();
export const sameClassName = (a: string, b: string) => nameKey(a) === nameKey(b);
