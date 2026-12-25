import { hhmm } from './completion.js';
import type { Tables } from './database.types.js';
import { classOccurrences, type Occurrence, type RecurringClass } from './recurrence.js';
import { replacedMeetings, slotSpan, type ClassWork } from './replace-class.js';
import { weekdayOf } from './time.js';

export type Pattern = Pick<Tables<'class_patterns'>, 'id' | 'class_id' | 'kind' | 'weekdays' | 'start_time' | 'end_time' | 'location'>;
export type Follow = (weekday: number, time: string) => Pattern | undefined;

const minutesInto = (p: Pattern) => Number(p.start_time.slice(0, 2)) * 60 + Number(p.start_time.slice(3, 5));
const byStart = (a: Pattern, b: Pattern) => minutesInto(a) - minutesInto(b);
const without = <T>(list: T[], index: number) => list.filter((_, i) => i !== index);

function pairInOrder(left: Pattern[], joined: Pattern[]): [Pattern, Pattern][] {
  if (!left.length || !joined.length) return [];
  if (left.length === joined.length) return left.map((p, i) => [p, joined[i]]);
  const shift = (pairs: [Pattern, Pattern][]) => pairs.reduce((sum, [a, b]) => sum + Math.abs(minutesInto(a) - minutesInto(b)), 0);
  const tries = left.length > joined.length ? left.map((_, i) => pairInOrder(without(left, i), joined)) : joined.map((_, i) => pairInOrder(left, without(joined, i)));
  return tries.reduce((best, pairs) => (shift(pairs) < shift(best) ? pairs : best));
}

export function followMeetings(before: Pattern[], after: Pattern[]): Follow {
  const on = (list: Pattern[], weekday: number) => list.filter((p) => p.kind === 'meeting' && p.weekdays.includes(weekday)).sort(byStart);
  return (weekday, time) => {
    const [was, now] = [on(before, weekday), on(after, weekday)];
    const from = was.find((p) => hhmm(p.start_time) === hhmm(time));
    if (!from) return undefined;
    const left = was.filter((p) => !now.some((q) => q.id === p.id));
    const joined = now.filter((p) => !was.some((q) => q.id === p.id));
    return now.find((p) => p.id === from.id) ?? pairInOrder(left, joined).find(([p]) => p === from)?.[1];
  };
}

export const markKey = (id: string, time: string) => `${id} ${hhmm(time)}`;

export function rekeyCompletions(
  follow: Follow,
  rows: { id: string; occurrence_date: string; occurrence_time: string | null }[],
  origins: ReadonlyMap<string, string> = new Map(),
): { to: string; ids: string[] }[] {
  const held = new Set(rows.flatMap((r) => (r.occurrence_time ? [`${r.occurrence_date} ${hhmm(r.occurrence_time)}`] : [])));
  let pending = rows.flatMap((r) => {
    if (!r.occurrence_time) return [];
    const time = hhmm(r.occurrence_time);
    const origin = origins.get(markKey(r.id, time)) ?? time;
    const to = hhmm(follow(weekdayOf(r.occurrence_date), origin)?.start_time ?? origin);
    return to === time ? [] : [{ id: r.id, to, from: `${r.occurrence_date} ${time}`, at: `${r.occurrence_date} ${to}` }];
  });
  const steps: { to: string; ids: string[] }[] = [];
  for (;;) {
    const round = pending.filter((m, i) => !held.has(m.at) && pending.findIndex((n) => n.at === m.at) === i);
    if (!round.length) return steps;
    for (const m of round) {
      held.delete(m.from);
      held.add(m.at);
    }
    for (const to of new Set(round.map((m) => m.to))) steps.push({ to, ids: round.filter((m) => m.to === to).map((m) => m.id) });
    pending = pending.filter((m) => !round.includes(m));
  }
}

export type Placement = Pick<ClassWork, 'due_at' | 'duration_minutes'>;
export const testKey = (id: string, dueAt: string) => `${id} ${Date.parse(dueAt)}`;
type TimedClass = RecurringClass & { patterns: Pattern[] };

const PARTED_MS = 30 * 60_000;
const length = (o: Pick<Occurrence, 'startsAt' | 'endsAt'>) => o.endsAt.getTime() - o.startsAt.getTime();
const gaps = (meetings: Occurrence[]) => length(slotSpan(meetings)!) - meetings.reduce((sum, m) => sum + length(m), 0);

function placeAfter(before: TimedClass, after: TimedClass, follow: Follow, work: ClassWork, tz: string): Placement | null {
  const from = replacedMeetings(before, work, tz);
  if (!from.length) return null;
  const { date } = from[0];
  const meetings = classOccurrences(after, date, date, tz);
  const to = from.flatMap((m) => {
    const pattern = follow(weekdayOf(date), m.time!);
    return meetings.find((o) => o.patternId === pattern?.id) ?? [];
  });
  if (!to.length) return null;
  const same = to.length === from.length && to.every((m, i) => +m.startsAt === +from[i].startsAt && +m.endsAt === +from[i].endsAt);
  if (same) return null;
  const inOrder = [...to].sort((a, b) => +a.startsAt - +b.startsAt);
  const slot = gaps(inOrder) > gaps(from) + PARTED_MS ? to[0] : slotSpan(inOrder)!;
  return { due_at: slot.startsAt.toISOString(), duration_minutes: work.kind === 'exam' ? length(slot) / 60_000 : work.duration_minutes };
}

export function movedTests(
  before: TimedClass,
  after: TimedClass,
  coursework: (ClassWork & { id: string })[],
  tz: string,
  origins: ReadonlyMap<string, Placement> = new Map(),
): (Placement & { id: string })[] {
  const follow = followMeetings(before.patterns, after.patterns);
  return coursework.flatMap((now) => {
    const { due_at, duration_minutes } = origins.get(testKey(now.id, now.due_at)) ?? now;
    const to = placeAfter(before, after, follow, { ...now, due_at, duration_minutes }, tz) ?? { due_at, duration_minutes };
    return Date.parse(to.due_at) === Date.parse(now.due_at) && to.duration_minutes === now.duration_minutes ? [] : [{ id: now.id, ...to }];
  });
}

const timesOf = (p: Pattern) => JSON.stringify([p.kind, [...p.weekdays].sort(), hhmm(p.start_time), hhmm(p.end_time), p.location]);

export function patternWrites(form: { row: Pattern; edits?: Partial<Pattern> }[], known: string[], stored: Pattern[]): { upsert: Pattern[]; remove: string[]; after: Pattern[] } {
  const kept = new Set(form.map((f) => f.row.id));
  const remove = known.filter((id) => !kept.has(id));
  const theirs = new Set(stored.filter((p) => !kept.has(p.id) && !known.includes(p.id)).map(timesOf));
  const upsert = form.flatMap(({ row, edits }) => {
    if (!edits) return theirs.has(timesOf(row)) ? [] : [row];
    if (!Object.keys(edits).length) return [];
    const now = stored.find((p) => p.id === row.id);
    return [now ? { ...now, ...edits } : row];
  });
  const written = new Set([...remove, ...upsert.map((p) => p.id)]);
  return { upsert, remove, after: [...stored.filter((p) => !written.has(p.id)), ...upsert] };
}
