import type { Json, TablesInsert } from '../../shared/database.types.js';
import type { SyllabusExtraction, SyllabusResult } from '../../shared/syllabus.js';
import { MAX_SYLLABUS_BYTES, SYLLABUS_TOO_BIG } from '../../shared/syllabus-size.js';
import { utcToZoned, zonedToUtc } from '../../shared/time.js';
import { geminiEnabled } from '../gemini.js';
import { HttpError } from '../http.js';
import { getPushSender } from '../push/sender.js';
import type { Db } from '../supabase.js';
import { extractGemini } from './extract-gemini.js';
import { extractRule, mergeOfficeHours } from './extract-rule.js';
import { pdfText } from './extract-text.js';

export type CourseworkCandidate = { date: string; kind: string; title: string; courseworkId: string | null };

/** Canvas wins: a syllabus item on the same local date and of the same kind as Canvas coursework (stored or still in review) is a likely duplicate. */
export function findDuplicate(item: { date: string; kind: string }, canvas: CourseworkCandidate[]): CourseworkCandidate | undefined {
  return canvas.find((c) => c.date === item.date && c.kind === item.kind);
}

const DEFAULT_TIME = { exam: '09:00', quiz: '09:00', assignment: '23:59', project: '23:59' } as const;

/**
 * Read an uploaded syllabus and queue everything found in the review list. Re-uploads don't re-queue items.
 * `section`: the student's picked section(s), so only their exams and due dates come through where those differ by section.
 */
export async function processSyllabus(db: Db, userId: string, classId: string, path: string, section?: string): Promise<SyllabusResult> {
  if (!path.startsWith(`${userId}/${classId}/`)) throw new HttpError(400, 'File is not in this class’s folder');
  const [{ data: cls }, { data: profile, error: profileError }] = await Promise.all([
    db.from('classes').select('id, name, start_date, end_date, teacher, teacher_email, teacher_phone').eq('id', classId).eq('user_id', userId).single(),
    db.from('profiles').select('timezone').eq('user_id', userId).single(),
  ]);
  if (!cls) throw new HttpError(404, 'Class not found');
  if (profileError) throw profileError;
  const tz = profile?.timezone ?? 'America/New_York';

  const file = await db.storage.from('syllabi').download(path);
  if (file.error) throw new HttpError(404, 'Syllabus file not found');
  if (file.data.size > MAX_SYLLABUS_BYTES) throw new HttpError(413, SYLLABUS_TOO_BIG);
  const bytes = new Uint8Array(await file.data.arrayBuffer());

  let found: SyllabusExtraction | null = geminiEnabled() ? await extractGemini(bytes, cls.name, cls.start_date, cls.end_date, section) : null;
  if (!found) {
    let text: string;
    try {
      text = await pdfText(bytes);
    } catch {
      throw new HttpError(400, 'Could not read that PDF');
    }
    found = extractRule(text, cls.start_date, section);
  }

  const [{ data: existing }, { data: canvasCw }, { data: canvasPending }, { data: patterns }] = await Promise.all([
    db.from('review_items').select('external_key').eq('user_id', userId).eq('source', 'syllabus').eq('class_id', classId),
    db.from('coursework').select('id, kind, title, due_at').eq('user_id', userId).eq('class_id', classId).eq('source', 'canvas'),
    db.from('review_items').select('payload').eq('user_id', userId).eq('class_id', classId).eq('source', 'canvas').eq('status', 'pending'),
    db.from('class_patterns').select('weekdays, start_time').eq('user_id', userId).eq('class_id', classId).eq('kind', 'office_hours'),
  ]);
  const seen = new Set((existing ?? []).map((r) => r.external_key));
  const canvas: CourseworkCandidate[] = [
    ...(canvasCw ?? []).map((c) => ({ date: utcToZoned(new Date(c.due_at), tz).date, kind: c.kind, title: c.title, courseworkId: c.id })),
    ...(canvasPending ?? [])
      .map((r) => r.payload as { kind?: string; due_at?: string; title?: string })
      .filter((p) => p.kind && p.due_at)
      .map((p) => ({ date: utcToZoned(new Date(p.due_at!), tz).date, kind: p.kind!, title: p.title ?? '', courseworkId: null })),
  ];

  const rows: TablesInsert<'review_items'>[] = [];
  const result: SyllabusResult = { exams: 0, coursework: 0, officeHours: 0, contact: false, duplicates: 0, skipped: 0 };
  type Row = { kind: string; payload: NonNullable<Json>; is_likely_duplicate?: boolean; duplicate_of_coursework_id?: string | null };
  const add = (key: string, row: Row) => {
    if (seen.has(key)) return void result.skipped++;
    seen.add(key);
    // Bulk inserts need the same columns on every row (PostgREST sends null, not the default, for missing ones).
    rows.push({ is_likely_duplicate: false, duplicate_of_coursework_id: null, ...row, user_id: userId, source: 'syllabus', class_id: classId, external_key: key, fingerprint: key });
  };

  const items = [
    ...found.exams.map((e) => ({ ...e, kind: 'exam' as const })),
    ...found.coursework.map((c) => ({ ...c, durationMinutes: null })),
  ];
  for (const item of items) {
    const dup = findDuplicate(item, canvas);
    add(`syllabus:${classId}:${item.kind}:${item.date}:${item.title.toLowerCase()}`, {
      kind: 'coursework_new',
      payload: {
        title: item.title, kind: item.kind, class_id: classId, due_at: zonedToUtc(item.date, item.time ?? DEFAULT_TIME[item.kind], tz).toISOString(),
        // Whether the syllabus gave a time: only then may an exam or quiz keep a time outside class when approved.
        duration_minutes: item.durationMinutes, time_stated: item.time != null, ...(dup && { duplicate_title: dup.title }),
      },
      is_likely_duplicate: !!dup,
      duplicate_of_coursework_id: dup?.courseworkId ?? null,
    });
    if (item.kind === 'exam') result.exams++;
    else result.coursework++;
    if (dup) result.duplicates++;
  }
  for (const oh of mergeOfficeHours(found.officeHours, patterns ?? [])) {
    add(`syllabus:${classId}:office_hours:${oh.weekdays.join('')}:${oh.startTime}`, {
      kind: 'office_hours',
      payload: { weekdays: oh.weekdays, start_time: oh.startTime, end_time: oh.endTime, location: oh.location },
    });
    result.officeHours++;
  }
  // Only when it says something the class doesn't have yet (a class made from this syllabus already has its contact).
  const newContact = (found.teacher && found.teacher !== cls.teacher) || (found.teacherEmail && found.teacherEmail !== cls.teacher_email) || (found.teacherPhone && found.teacherPhone !== cls.teacher_phone);
  if (newContact) {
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
