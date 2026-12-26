import type { Tables } from '../../shared/database.types.js';
import { utcToZoned } from '../../shared/time.js';

export type EarlierReview = Pick<Tables<'review_items'>, 'id' | 'kind' | 'external_key' | 'fingerprint' | 'status' | 'created_at' | 'coursework_id' | 'payload'>;
export type StoredWork = Pick<Tables<'coursework'>, 'id' | 'kind' | 'title' | 'due_at' | 'source'>;
export type SyllabusItem = { kind: string; date: string; title: string; time: string | null };

type Match =
  | { type: 'seen' | 'new' | 'repeats'; stale: string[] }
  | { type: 'moved'; stored: StoredWork; stale: string[] };

export const itemKey = (classId: string, item: SyllabusItem) => `syllabus:${classId}:${item.kind}:${item.date}:${item.title.toLowerCase()}`;
export const itemFingerprint = (key: string, item: SyllabusItem) => `${key}:${item.time ?? ''}`;
function groupBy<T>(all: T[], name: (one: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const one of all) groups.set(name(one), [...(groups.get(name(one)) ?? []), one]);
  return groups;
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

  return {
    match(item: SyllabusItem): Match {
      const key = itemKey(classId, item);
      const name = withoutDate(key);
      if (repeats(name)) return { type: 'repeats', stale: [] };
      const past = history.get(name) ?? [];
      const latest = past.at(-1);
      if (latest && (latest.fingerprint === itemFingerprint(key, item) || latest.fingerprint === key)) return { type: 'seen', stale: [] };
      const stale = past.filter((r) => r.status === 'pending').map((r) => r.id);
      const work = storedByName.get(name)?.[0];
      if (!work) return { type: 'new', stale };
      const at = utcToZoned(new Date(work.due_at), tz);
      const unmoved = at.date === item.date && (item.time == null || at.time.slice(0, 5) === item.time.slice(0, 5));
      return unmoved ? { type: 'seen', stale } : { type: 'moved', stored: work, stale };
    },
    unnamed: [
      ...stored.filter((c) => !uploaded.has(nameOf(c))).map((c) => ({ date: utcToZoned(new Date(c.due_at), tz).date, kind: c.kind, title: c.title, courseworkId: c.id })),
      ...[...history].filter(([name]) => !uploaded.has(name)).flatMap(([, past]) => past).filter((r) => r.status === 'pending' && r.kind === 'coursework_new')
        .map((r) => r.payload as { kind: string; due_at: string; title: string })
        .map((p) => ({ date: utcToZoned(new Date(p.due_at), tz).date, kind: p.kind, title: p.title, courseworkId: null })),
    ],
  };
}
