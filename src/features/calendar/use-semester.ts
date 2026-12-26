import { COURSEWORK_KINDS } from '../../../shared/coursework';
import { addDays, zonedToUtc } from '../../../shared/time';
import { useCached } from '../../lib/cache';
import { supabase } from '../../lib/supabase';
import { DEFAULT_COLOR } from './build-items';
import { pickSemester, stepSemester, type DueRow, type Semester } from './semester-weeks';

async function fetchSemesters(): Promise<Semester[]> {
  const { data, error } = await supabase.from('semesters').select('id, name, start_date, end_date');
  if (error) throw error;
  return data;
}

async function fetchWork({ start_date, end_date }: Semester, tz: string): Promise<DueRow[]> {
  const { data, error } = await supabase
    .from('coursework')
    .select('id, kind, title, due_at, is_completed, classes(color)')
    .gte('due_at', zonedToUtc(start_date, '00:00', tz).toISOString())
    .lt('due_at', zonedToUtc(addDays(end_date, 1), '00:00', tz).toISOString());
  if (error) throw error;
  return data.flatMap((row) => {
    const type = COURSEWORK_KINDS.find((k) => k === row.kind);
    return type ? [{ id: row.id, type, title: row.title, due_at: row.due_at, done: row.is_completed, color: row.classes?.color ?? DEFAULT_COLOR }] : [];
  });
}

export function useSemester({ active, anchor, today, tz }: { active: boolean; anchor: string; today: string; tz: string | undefined }) {
  const list = useCached(active ? 'semester-list' : null, fetchSemesters, { keep: 1 });
  const semesters = list.data ?? [];
  const semester = pickSemester(semesters, anchor);
  const key = active && semester && tz ? `semester-work:${tz}:${semester.start_date}:${semester.end_date}` : null;
  const work = useCached(key, () => fetchWork(semester!, tz!), { keep: 2 });
  return {
    semester,
    work: work.data,
    error: list.error ?? work.error,
    ready: !!list.data && (!semester || !!work.data),
    title: semester?.name ?? 'Semester',
    turnsOn: semester?.start_date ?? anchor,
    isCurrent: !semester || semester.id === pickSemester(semesters, today)?.id,
    step: (dir: 1 | -1) => stepSemester(semesters, anchor, dir, today),
  };
}

export type SemesterState = ReturnType<typeof useSemester>;
