import type { Tables } from '../../shared/database.types.js';
import { utcToZoned } from '../../shared/time.js';

export type EarlierReview = Pick<Tables<'review_items'>, 'id' | 'kind' | 'external_key' | 'fingerprint' | 'status' | 'created_at' | 'coursework_id' | 'payload'>;
export type StoredWork = Pick<Tables<'coursework'>, 'id' | 'kind' | 'title' | 'due_at' | 'duration_minutes' | 'source'>;
export type SyllabusItem = { kind: string; date: string; title: string; time: string | null };

type Match =
  | { type: 'seen' | 'new' | 'repeats'; waiting?: string }
  | { type: 'moved'; stored: StoredWork; waiting?: string };

export const itemKey = (classId: string, item: SyllabusItem) => `syllabus:${classId}:${item.kind}:${item.date}:${item.title.toLowerCase()}`;
export const itemFingerprint = (key: string, item: SyllabusItem) => `${key}:${item.time ?? ''}`;
function groupBy<T>(all: T[], name: (one: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const one of all) groups.set(name(one), [...(groups.get(name(one)) ?? []), one]);
  return groups;
}
const numbers = (title: string) => (title.match(/\d+/g) ?? []).join(' ');
const words = (title: string) => [...title.toLowerCase().matchAll(/\p{L}{4,}/gu)].map(([word]) => word);
function mayBeReworded(a: string, b: string): boolean {
  if (numbers(a) && numbers(b)) return numbers(a) === numbers(b);
  return words(a).some((w) => words(b).includes(w));
}
const withoutDate = (key: string) => key.replace(/:\d{4}-\d{2}-\d{2}:/, ':');

export function matchEarlier(classId: string, items: SyllabusItem[], reviews: EarlierReview[], coursework: StoredWork[], tz: string) {
  const history = groupBy(
    reviews.filter((r) => r.external_key && r.kind.startsWith('coursework_')).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)),
    (r) => withoutDate(r.external_key!),
  );
  const uploaded = groupBy(items.map((i) => itemKey(classId, i)), withoutDate);
  const stored = coursework.filter((c) => c.source === 'syllabus');
  const linked = new Map<string, string>();
  for (const [name, past] of history) {
    for (const r of past) {
      const id = r.coursework_id ?? (r.payload as { undo?: { coursework_id?: string } }).undo?.coursework_id;
      if (id) linked.set(id, name);
    }
  }
  const nameOf = (c: StoredWork) => linked.get(c.id) ?? `syllabus:${classId}:${c.kind}:${c.title.toLowerCase()}`;
  const storedByName = groupBy(stored, nameOf);
  const repeats = (name: string) => {
    const past = history.get(name) ?? [];
    const waiting = past.filter((r) => r.status === 'pending' && r.kind === 'coursework_new');
    return new Set(uploaded.get(name)).size > 1
      || (storedByName.get(name)?.length ?? 0) + waiting.length > 1
      || [...groupBy(past, (r) => r.created_at).values()].some((batch) => batch.length > 1);
  };
  const statedTime = (r: EarlierReview): string | null => {
    if (r.fingerprint !== r.external_key) return r.fingerprint?.slice(r.external_key!.length + 1) || null;
    const p = r.payload as { due_at?: string; time_stated?: boolean };
    return p.time_stated && p.due_at ? utcToZoned(new Date(p.due_at), tz).time : null;
  };

  function match(item: SyllabusItem): Match {
    const key = itemKey(classId, item);
    const name = withoutDate(key);
    if (repeats(name)) return { type: 'repeats' };
    const past = history.get(name) ?? [];
    const latest = past.at(-1);
    const work = storedByName.get(name)?.[0];
    if (latest?.external_key === key) {
      const before = statedTime(latest);
      const turnedDown = latest.status === 'rejected' || (latest.status === 'approved' && !work);
      if (item.time == null || before === item.time || (before == null && turnedDown)) return { type: 'seen' };
    }
    const waiting = past.find((r) => r.status === 'pending')?.id;
    if (!work) return { type: 'new', waiting };
    const at = utcToZoned(new Date(work.due_at), tz);
    const unmoved = at.date === item.date && (item.time == null || at.time === item.time);
    return unmoved ? { type: 'seen', waiting } : { type: 'moved', stored: work, waiting };
  }

  const dropped = [
    ...stored.filter((c) => !uploaded.has(nameOf(c))).map((c) => ({ due: c.due_at, kind: c.kind, title: c.title, courseworkId: c.id as string | null })),
    ...[...history].filter(([name]) => !uploaded.has(name)).flatMap(([, past]) => past).filter((r) => r.status === 'pending' && r.kind === 'coursework_new')
      .map((r) => r.payload as { kind: string; due_at: string; title: string })
      .map((p) => ({ due: p.due_at, kind: p.kind, title: p.title, courseworkId: null })),
  ].map(({ due, ...c }) => ({ ...c, date: utcToZoned(new Date(due), tz).date }));
  const sameDay = <T extends { kind: string; date: string }>(all: T[], one: { kind: string; date: string }) => all.filter((o) => o.kind === one.kind && o.date === one.date);

  function reworded(item: SyllabusItem) {
    const [old, ...others] = sameDay(dropped, item);
    const fresh = new Set(sameDay(items, item).filter((i) => match(i).type === 'new').map((i) => itemKey(classId, i)));
    return old && !others.length && fresh.size === 1 && mayBeReworded(old.title, item.title) ? old : undefined;
  }

  return { match, reworded };
}
