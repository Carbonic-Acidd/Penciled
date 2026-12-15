import type { Json, TablesInsert } from '../../shared/database.types.js';
import type { SyllabusExtraction, SyllabusResult } from '../../shared/syllabus.js';
import { utcToZoned, zonedToUtc } from '../../shared/time.js';
import { geminiEnabled } from '../gemini.js';
import { HttpError } from '../http.js';
import { getPushSender } from '../push/sender.js';
import type { Db } from '../supabase.js';
import { extractGemini } from './extract-gemini.js';
import { extractRule } from './extract-rule.js';
import { pdfText } from './extract-text.js';

export type ExamCandidate = { date: string; title: string; courseworkId: string | null };

/** Canvas wins: a syllabus exam on the same date as a Canvas exam (stored or still in review) is a likely duplicate. */
export function findDuplicate(examDate: string, canvasExams: ExamCandidate[]): ExamCandidate | undefined {
  return canvasExams.find((c) => c.date === examDate);
}

/** Read an uploaded syllabus and queue everything found in the review list. Re-uploads don't re-queue items. */
export async function processSyllabus(db: Db, userId: string, classId: string, path: string): Promise<SyllabusResult> {
  if (!path.startsWith(`${userId}/${classId}/`)) throw new HttpError(400, 'File is not in this class’s folder');
  const [{ data: cls }, { data: profile }] = await Promise.all([
    db.from('classes').select('id, name, start_date, end_date').eq('id', classId).eq('user_id', userId).single(),
    db.from('profiles').select('timezone').eq('user_id', userId).single(),
  ]);
  if (!cls) throw new HttpError(404, 'Class not found');
  const tz = profile?.timezone ?? 'America/New_York';

  const file = await db.storage.from('syllabi').download(path);
  if (file.error) throw new HttpError(404, 'Syllabus file not found');
  const bytes = new Uint8Array(await file.data.arrayBuffer());

  let found: SyllabusExtraction | null = geminiEnabled() ? await extractGemini(bytes, cls.name, cls.start_date, cls.end_date) : null;
  if (!found) {
    let text: string;
    try {
      text = await pdfText(bytes);
    } catch {
      throw new HttpError(400, 'Could not read that PDF');
    }
    found = extractRule(text, cls.start_date);
  }

  const [{ data: existing }, { data: canvasCw }, { data: canvasPending }] = await Promise.all([
    db.from('review_items').select('external_key').eq('user_id', userId).eq('source', 'syllabus').eq('class_id', classId),
    db.from('coursework').select('id, title, due_at').eq('user_id', userId).eq('class_id', classId).eq('source', 'canvas').eq('kind', 'exam'),
    db.from('review_items').select('payload').eq('user_id', userId).eq('class_id', classId).eq('source', 'canvas').eq('status', 'pending'),
  ]);
  const seen = new Set((existing ?? []).map((r) => r.external_key));
  const canvasExams: ExamCandidate[] = [
    ...(canvasCw ?? []).map((c) => ({ date: utcToZoned(new Date(c.due_at), tz).date, title: c.title, courseworkId: c.id })),
    ...(canvasPending ?? [])
      .map((r) => r.payload as { kind?: string; due_at?: string; title?: string })
      .filter((p) => p.kind === 'exam' && p.due_at)
      .map((p) => ({ date: utcToZoned(new Date(p.due_at!), tz).date, title: p.title ?? '', courseworkId: null })),
  ];

  const rows: TablesInsert<'review_items'>[] = [];
  const result: SyllabusResult = { exams: 0, officeHours: 0, contact: false, duplicates: 0, skipped: 0 };
  type Row = { kind: string; payload: NonNullable<Json>; is_likely_duplicate?: boolean; duplicate_of_coursework_id?: string | null };
  const add = (key: string, row: Row) => {
    if (seen.has(key)) return void result.skipped++;
    seen.add(key);
    // Bulk inserts need the same columns on every row (PostgREST sends null, not the default, for missing ones).
    rows.push({ is_likely_duplicate: false, duplicate_of_coursework_id: null, ...row, user_id: userId, source: 'syllabus', class_id: classId, external_key: key, fingerprint: key });
  };

  for (const exam of found.exams) {
    const dup = findDuplicate(exam.date, canvasExams);
    add(`syllabus:${classId}:exam:${exam.date}:${exam.title.toLowerCase()}`, {
      kind: 'coursework_new',
      payload: {
        title: exam.title, kind: 'exam', class_id: classId, due_at: zonedToUtc(exam.date, exam.time ?? '09:00', tz).toISOString(),
        duration_minutes: exam.durationMinutes, ...(dup && { duplicate_title: dup.title }),
      },
      is_likely_duplicate: !!dup,
      duplicate_of_coursework_id: dup?.courseworkId ?? null,
    });
    result.exams++;
    if (dup) result.duplicates++;
  }
  for (const oh of found.officeHours) {
    add(`syllabus:${classId}:office_hours:${oh.weekdays.join('')}:${oh.startTime}`, {
      kind: 'office_hours',
      payload: { weekdays: oh.weekdays, start_time: oh.startTime, end_time: oh.endTime, location: oh.location },
    });
    result.officeHours++;
  }
  if (found.teacher || found.teacherEmail || found.teacherPhone) {
    add(`syllabus:${classId}:contact:${(found.teacherEmail ?? found.teacher ?? found.teacherPhone)!.toLowerCase()}`, {
      kind: 'teacher_contact',
      payload: { teacher: found.teacher, teacher_email: found.teacherEmail, teacher_phone: found.teacherPhone },
    });
    result.contact = true;
  }

  if (rows.length) {
    const { error } = await db.from('review_items').insert(rows);
    if (error) throw error;
    await getPushSender().send(userId, { title: `${rows.length} syllabus item${rows.length === 1 ? '' : 's'} to review`, body: cls.name, url: '/review' });
  }
  return result;
}
