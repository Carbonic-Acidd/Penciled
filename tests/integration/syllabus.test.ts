import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST } from '../../api/syllabus';
import { decideReviews } from '../../server/review/apply';
import { createServiceClient, createUserClient, type Db } from '../../server/supabase';
import { makePdf, SAMPLE_SYLLABUS } from '../fixtures/make-pdf';
import { accessToken, DEV_USER_ID, signIn, supabaseUp } from './helpers';

// A class of its own with fixed term dates, so year inference is deterministic.
const SEMESTER_ID = 'd0000000-0000-0000-0000-0000000000a1';
const CLASS_ID = 'd0000000-0000-0000-0000-0000000000c1';
const path = `${DEV_USER_ID}/${CLASS_ID}/syllabus-test.pdf`;

describe.skipIf(!supabaseUp)('POST /api/syllabus', () => {
  let service: Db;
  let jwt: string;
  const call = (body: object, token = jwt) =>
    POST(new Request('http://localhost/api/syllabus', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));

  beforeAll(async () => {
    service = createServiceClient();
    await service.from('semesters').upsert({ id: SEMESTER_ID, user_id: DEV_USER_ID, name: 'Syllabus test term', start_date: '2027-01-07', end_date: '2027-04-30' });
    await service.from('classes').upsert({ id: CLASS_ID, user_id: DEV_USER_ID, semester_id: SEMESTER_ID, name: 'PHYS 1151 Physics', start_date: '2027-01-07', end_date: '2027-04-30' });
    const user = await signIn('dev@penciled.local');
    jwt = await accessToken(user);
    // Upload as the user (storage RLS), and put Canvas items on the Midterm 2 and Quiz 2 dates.
    const up = await user.storage.from('syllabi').upload(path, new Blob([makePdf(SAMPLE_SYLLABUS) as BlobPart], { type: 'application/pdf' }), { upsert: true });
    if (up.error) throw up.error;
    const { error } = await service.from('coursework').insert([
      { user_id: DEV_USER_ID, class_id: CLASS_ID, kind: 'exam', title: 'Midterm Exam 2', due_at: '2027-03-25T22:00:00Z', source: 'canvas', canvas_assignment_id: 880001 },
      { user_id: DEV_USER_ID, class_id: CLASS_ID, kind: 'quiz', title: 'Quiz 2 (Canvas)', due_at: '2027-03-04T14:00:00Z', source: 'canvas', canvas_assignment_id: 880002 },
    ]);
    if (error) throw error;
  });

  afterAll(async () => {
    if (!service) return;
    await service.from('semesters').delete().eq('id', SEMESTER_ID); // cascades to the class, its coursework and review items
    await service.storage.from('syllabi').remove([path]);
  });

  it('queues exams, other coursework, office hours and contact for review, tagging Canvas duplicates', async () => {
    const res = await call({ classId: CLASS_ID, path });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ exams: 3, coursework: 3, officeHours: 1, contact: true, duplicates: 2, skipped: 0 });
    const { data: items } = await service.from('review_items').select('kind, payload, is_likely_duplicate, status, duplicate_of_coursework_id').eq('user_id', DEV_USER_ID).eq('class_id', CLASS_ID).eq('source', 'syllabus');
    expect(items!.every((i) => i.status === 'pending')).toBe(true);
    const dupes = items!.filter((i) => i.is_likely_duplicate);
    expect(dupes.map((i) => (i.payload as { title: string }).title).sort()).toEqual(['Midterm 2', 'Quiz 2']);
    expect(dupes.every((i) => i.duplicate_of_coursework_id)).toBe(true);
    expect(items!.map((i) => i.kind).sort()).toEqual([...Array(6).fill('coursework_new'), 'office_hours', 'teacher_contact']);
    const homework = items!.find((i) => (i.payload as { title: string }).title === 'Homework 3')!.payload;
    expect(homework).toMatchObject({ kind: 'assignment', due_at: '2027-02-06T04:59:00.000Z' });
    const contact = items!.find((i) => i.kind === 'teacher_contact')!.payload;
    expect(contact).toMatchObject({ teacher: 'Dr. Priya Patel', teacher_email: 'p.patel@northeastern.edu' });
    // Nothing reached the calendar.
    const { data: cw } = await service.from('coursework').select('id').eq('user_id', DEV_USER_ID).eq('class_id', CLASS_ID).eq('source', 'syllabus');
    expect(cw).toEqual([]);
  });

  it('does not queue the same findings twice', async () => {
    const res = await call({ classId: CLASS_ID, path });
    expect(await res.json()).toMatchObject({ skipped: 8 });
  });

  it('reads as usual with a blank section', async () => {
    const res = await call({ classId: CLASS_ID, path, section: '  ' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ exams: 3, coursework: 3, skipped: 8 });
  });

  it('refuses a path outside the class folder', async () => {
    const res = await call({ classId: CLASS_ID, path: `${DEV_USER_ID}/other-class/x.pdf` });
    expect(res.status).toBe(400);
  });

  it('another user cannot read this user’s syllabus', async () => {
    const other = await accessToken(await signIn('other@penciled.local'));
    const res = await call({ classId: CLASS_ID, path }, other);
    expect(res.status).toBe(400); // path isn't in the caller's folder
  });

  it('an approved exam or quiz on a class day takes the class slot unless the syllabus put it outside class', async () => {
    // The class meets Thursdays 8–8:50 and 9–9:50am: Quiz 2 (Thu Mar 4, no time, so 9am by default) starts with the first
    // meeting, not the 9am one; Midterm 1 (Thu Feb 18, 6pm) stays.
    await service.from('class_patterns').insert([
      { user_id: DEV_USER_ID, class_id: CLASS_ID, kind: 'meeting', weekdays: [4], start_time: '08:00', end_time: '08:50' },
      { user_id: DEV_USER_ID, class_id: CLASS_ID, kind: 'meeting', weekdays: [4], start_time: '09:00', end_time: '09:50' },
    ]);
    const { data: items } = await service.from('review_items').select('id, payload').eq('user_id', DEV_USER_ID).eq('class_id', CLASS_ID).eq('source', 'syllabus');
    const ids = items!.filter((i) => ['Quiz 2', 'Midterm 1'].includes((i.payload as { title: string }).title)).map((i) => i.id);
    expect(await decideReviews(createUserClient(jwt), DEV_USER_ID, 'approve', ids)).toMatchObject({ approved: 2, failed: [] });
    const { data: cw } = await service.from('coursework').select('title, due_at, duration_minutes').eq('user_id', DEV_USER_ID).eq('class_id', CLASS_ID).eq('source', 'syllabus').order('title');
    expect(cw!.map((c) => [c.title, new Date(c.due_at).toISOString(), c.duration_minutes])).toEqual([
      ['Midterm 1', '2027-02-18T23:00:00.000Z', 90],
      ['Quiz 2', '2027-03-04T13:00:00.000Z', null],
    ]);
  });

  it('an approved syllabus item that is already past due goes on the calendar done; upcoming ones don’t', async () => {
    const { data: items } = await service.from('review_items').select('id, payload').eq('user_id', DEV_USER_ID).eq('class_id', CLASS_ID)
      .eq('source', 'syllabus').eq('kind', 'coursework_new').eq('status', 'pending').eq('is_likely_duplicate', false);
    const [past, ahead] = items!;
    const title = (i: typeof past) => (i.payload as { title: string }).title;
    const day = 86_400_000;
    const edits = { [past.id]: { due_at: new Date(Date.now() - 3 * day).toISOString() }, [ahead.id]: { due_at: new Date(Date.now() + 30 * day).toISOString() } };
    expect(await decideReviews(createUserClient(jwt), DEV_USER_ID, 'approve', [past.id, ahead.id], edits)).toMatchObject({ approved: 2, failed: [] });
    const { data: cw } = await service.from('coursework').select('title, is_completed, completed_at').eq('user_id', DEV_USER_ID).eq('class_id', CLASS_ID)
      .in('title', [title(past), title(ahead)]);
    const done = Object.fromEntries(cw!.map((c) => [c.title, [c.is_completed, c.completed_at !== null]]));
    expect(done).toEqual({ [title(past)]: [true, true], [title(ahead)]: [false, false] });
  });

  it('two approves of one item at once put it on the calendar once', async () => {
    const { data: item, error } = await service.from('review_items').insert({
      user_id: DEV_USER_ID, source: 'syllabus', class_id: CLASS_ID, kind: 'coursework_new', external_key: 'syllabus:race', fingerprint: 'syllabus:race',
      payload: { title: 'Race essay', kind: 'assignment', class_id: CLASS_ID, due_at: '2027-04-01T03:59:00Z', duration_minutes: null },
    }).select('id').single();
    if (error) throw error;
    const results = await Promise.all([1, 2].map(() => decideReviews(createUserClient(jwt), DEV_USER_ID, 'approve', [item.id])));
    expect(results.reduce((n, r) => n + r.approved, 0)).toBe(1);
    expect(results.flatMap((r) => r.failed)).toEqual([]);
    const { data: cw } = await service.from('coursework').select('id').eq('user_id', DEV_USER_ID).eq('class_id', CLASS_ID).eq('title', 'Race essay');
    expect(cw).toHaveLength(1);
    const { data: row } = await service.from('review_items').select('status, payload').eq('id', item.id).single();
    expect(row!.status).toBe('approved');
    expect((row!.payload as { undo?: { coursework_id?: string } }).undo?.coursework_id).toBe(cw![0].id);
  });

  it('an approve that fails to write leaves the item pending and adds nothing', async () => {
    const { data: item, error } = await service.from('review_items').insert({
      user_id: DEV_USER_ID, source: 'syllabus', class_id: CLASS_ID, kind: 'coursework_new', external_key: 'syllabus:bad-kind', fingerprint: 'syllabus:bad-kind',
      payload: { title: 'Bad kind', kind: 'lecture', class_id: CLASS_ID, due_at: '2027-04-02T03:59:00Z', duration_minutes: null },
    }).select('id').single();
    if (error) throw error;
    const result = await decideReviews(createUserClient(jwt), DEV_USER_ID, 'approve', [item.id]);
    expect(result.approved).toBe(0);
    expect(result.failed.map((f) => f.id)).toEqual([item.id]);
    const { data: row } = await service.from('review_items').select('status, decided_at').eq('id', item.id).single();
    expect(row).toEqual({ status: 'pending', decided_at: null });
  });
});

describe('syllabus duplicate tagging', () => {
  it('flags only an item of the same kind on a Canvas item’s date', async () => {
    const { findDuplicate } = await import('../../server/syllabus/syllabus');
    const canvas = [{ date: '2027-03-25', kind: 'exam', title: 'Midterm Exam 2', courseworkId: 'cw' }];
    expect(findDuplicate({ date: '2027-03-25', kind: 'exam' }, canvas)?.courseworkId).toBe('cw');
    expect(findDuplicate({ date: '2027-03-25', kind: 'quiz' }, canvas)).toBeUndefined();
    expect(findDuplicate({ date: '2027-02-18', kind: 'exam' }, canvas)).toBeUndefined();
  });
});
