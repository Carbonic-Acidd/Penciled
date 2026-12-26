import { randomUUID } from 'node:crypto';
import { isTest } from '../../shared/coursework.js';
import type { TablesInsert } from '../../shared/database.types.js';
import { replacedMeetings } from '../../shared/replace-class.js';
import { MAX_SYLLABUS_BYTES, SYLLABUS_TOO_BIG, type SyllabusExtraction, type SyllabusResult } from '../../shared/syllabus.js';
import { utcToZoned, zonedToUtc } from '../../shared/time.js';
import { geminiEnabled } from '../gemini.js';
import { HttpError } from '../http.js';
import { getPushSender } from '../push/sender.js';
import type { Db } from '../supabase.js';
import { itemFingerprint, itemKey, matchEarlier } from './earlier.js';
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
 * Read an uploaded syllabus and queue everything found in the review list. Re-uploads don't re-queue items; one whose date moved is queued as a change.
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

  const [reviewRead, courseworkRead, canvasRead, patternRead] = await Promise.all([
    db.from('review_items').select('id, kind, external_key, fingerprint, status, created_at, coursework_id, payload').eq('user_id', userId).eq('source', 'syllabus').eq('class_id', classId),
    db.from('coursework').select('id, kind, title, due_at, duration_minutes, source').eq('user_id', userId).eq('class_id', classId),
    db.from('review_items').select('payload').eq('user_id', userId).eq('class_id', classId).eq('source', 'canvas').eq('status', 'pending'),
    db.from('class_patterns').select('id, kind, weekdays, start_time, end_time, location').eq('user_id', userId).eq('class_id', classId),
  ]);
  const readError = reviewRead.error ?? courseworkRead.error ?? canvasRead.error ?? patternRead.error;
  if (readError) throw readError;
  const reviews = reviewRead.data ?? [];
  const coursework = courseworkRead.data ?? [];
  const patterns = patternRead.data ?? [];

  const items = [
    ...found.exams.map((e) => ({ ...e, kind: 'exam' as const })),
    ...found.coursework.map((c) => ({ ...c, durationMinutes: null })),
  ];
  const earlier = matchEarlier(classId, items, reviews, coursework, tz);
  const seen = new Set(reviews.map((r) => r.external_key));
  const canvas: CourseworkCandidate[] = [
    ...coursework.filter((c) => c.source === 'canvas').map((c) => ({ date: utcToZoned(new Date(c.due_at), tz).date, kind: c.kind, title: c.title, courseworkId: c.id })),
    ...(canvasRead.data ?? [])
      .map((r) => r.payload as { kind?: string; due_at?: string; title?: string })
      .filter((p) => p.kind && p.due_at)
      .map((p) => ({ date: utcToZoned(new Date(p.due_at!), tz).date, kind: p.kind!, title: p.title ?? '', courseworkId: null })),
  ];

  const rows: TablesInsert<'review_items'>[] = [];
  const outdated: string[] = [];
  const created_at = new Date().toISOString();
  const result: SyllabusResult = { exams: 0, coursework: 0, officeHours: 0, contact: false, duplicates: 0, skipped: 0 };
  type Row = Pick<TablesInsert<'review_items'>, 'kind' | 'payload' | 'previous' | 'coursework_id' | 'is_likely_duplicate' | 'duplicate_of_coursework_id'>;
  const add = (key: string, row: Row, fingerprint = key, id: string = randomUUID()) => {
    seen.add(key);
    // Bulk inserts need the same columns on every row (PostgREST sends null, not the default, for missing ones).
    rows.push({ is_likely_duplicate: false, duplicate_of_coursework_id: null, previous: null, coursework_id: null, ...row, id, created_at, user_id: userId, source: 'syllabus', class_id: classId, external_key: key, fingerprint });
  };
  const addOnce = (key: string, row: Row) => {
    if (seen.has(key)) result.skipped++;
    else add(key, row);
  };

  const read = new Set<string>();
  for (const item of items) {
    if (item.kind === 'exam') result.exams++;
    else result.coursework++;
    const key = itemKey(classId, item);
    const match = earlier.match(item);
    if (read.has(key) || match.type === 'seen' || (match.type === 'repeats' && seen.has(key))) {
      if (!read.has(key) && match.waiting) outdated.push(match.waiting);
      read.add(key);
      result.skipped++;
      continue;
    }
    read.add(key);
    const moved = match.type === 'moved' ? match.stored : null;
    const time = item.time ?? (moved ? utcToZoned(new Date(moved.due_at), tz).time : DEFAULT_TIME[item.kind]);
    const heldOutsideClass = !!moved && isTest(moved.kind) && !replacedMeetings({ ...cls, patterns }, { ...moved, class_id: classId }, tz).length;
    const due = {
      class_id: classId, due_at: zonedToUtc(item.date, time, tz).toISOString(),
      // Whether the syllabus gave a time: only then may an exam or quiz keep a time outside class when approved.
      duration_minutes: item.durationMinutes, time_stated: item.time != null || heldOutsideClass,
    };
    if (moved) {
      add(key, {
        kind: 'coursework_change', coursework_id: moved.id, payload: { ...due, title: moved.title, kind: moved.kind },
        previous: { title: moved.title, due_at: moved.due_at, kind: moved.kind },
      }, itemFingerprint(key, item), match.waiting);
      continue;
    }
    const dup = findDuplicate(item, canvas) ?? earlier.reworded(item);
    add(key, {
      kind: 'coursework_new', payload: { ...due, title: item.title, kind: item.kind, ...(dup && { duplicate_title: dup.title }) },
      is_likely_duplicate: !!dup, duplicate_of_coursework_id: dup?.courseworkId ?? null,
    }, itemFingerprint(key, item), match.waiting);
    if (dup) result.duplicates++;
  }
  for (const oh of mergeOfficeHours(found.officeHours, patterns.filter((p) => p.kind === 'office_hours'))) {
    addOnce(`syllabus:${classId}:office_hours:${oh.weekdays.join('')}:${oh.startTime}`, {
      kind: 'office_hours',
      payload: { weekdays: oh.weekdays, start_time: oh.startTime, end_time: oh.endTime, location: oh.location },
    });
    result.officeHours++;
  }
  // Only when it says something the class doesn't have yet (a class made from this syllabus already has its contact).
  const newContact = (found.teacher && found.teacher !== cls.teacher) || (found.teacherEmail && found.teacherEmail !== cls.teacher_email) || (found.teacherPhone && found.teacherPhone !== cls.teacher_phone);
  if (newContact) {
    addOnce(`syllabus:${classId}:contact:${(found.teacherEmail ?? found.teacher ?? found.teacherPhone)!.toLowerCase()}`, {
      kind: 'teacher_contact',
      payload: { teacher: found.teacher, teacher_email: found.teacherEmail, teacher_phone: found.teacherPhone },
    });
    result.contact = true;
  }

  if (rows.length) {
    const { error } = await db.from('review_items').upsert(rows);
    if (error) throw error;
  }
  if (outdated.length) {
    const { error } = await db.from('review_items').delete().in('id', outdated).eq('user_id', userId).eq('status', 'pending');
    if (error) throw error;
  }
  if (rows.length) {
    await getPushSender().send(userId, { title: `${rows.length} syllabus item${rows.length === 1 ? '' : 's'} to review`, body: cls.name, url: '/review' });
  }
  return result;
}
