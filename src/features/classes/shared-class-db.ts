import type { SharedClass } from '../../../shared/class-share';
import { supabase } from '../../lib/supabase';

export async function loadSemesters() {
  const { data, error } = await supabase.from('semesters').select('id, name, start_date, end_date, is_archived, classes(id, name, color, semester_id)').order('start_date');
  if (error) throw error;
  return data;
}

type NewClass = {
  shared: SharedClass;
  semesterId: string;
  newSemester: boolean;
  color: string;
  ids: { cls: string; patterns: string[]; coursework: string[] };
  picked: ReadonlySet<number>;
};

export async function addSharedClass({ shared, semesterId, newSemester, color, ids, picked }: NewClass): Promise<void> {
  const { semester, patterns, coursework } = shared;
  const made = newSemester ? 'semesters' : 'classes';
  try {
    if (newSemester) {
      const row = { id: semesterId, name: semester.name, start_date: semester.startDate, end_date: semester.endDate };
      const { error } = await supabase.from('semesters').upsert(row);
      if (error) throw error;
    }
    const cls = await supabase.from('classes').upsert({
      id: ids.cls, semester_id: semesterId, name: shared.name, teacher: shared.teacher, teacher_email: shared.teacherEmail,
      location: shared.location, color, start_date: shared.startDate, end_date: shared.endDate,
    });
    if (cls.error) throw cls.error;
    if (patterns.length) {
      const { error } = await supabase.from('class_patterns').upsert(patterns.map((p, i) => ({
        id: ids.patterns[i], class_id: ids.cls, kind: p.kind, weekdays: p.weekdays, start_time: p.startTime, end_time: p.endTime, location: p.location,
      })));
      if (error) throw error;
    }
    const work = coursework.flatMap((w, i) => (picked.has(i)
      ? [{ id: ids.coursework[i], class_id: ids.cls, kind: w.kind, title: w.title, due_at: w.dueAt, duration_minutes: w.minutes }]
      : []));
    if (work.length) {
      const { error } = await supabase.from('coursework').upsert(work);
      if (error) throw error;
    }
  } catch (error) {
    await supabase.from(made).delete().eq('id', newSemester ? semesterId : ids.cls);
    throw error;
  }
}
