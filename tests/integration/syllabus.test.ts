import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { POST } from '../../api/syllabus';
import { decideReviews } from '../../server/review/apply';
import { createClient } from '@supabase/supabase-js';
import { createServiceClient, createUserClient, type Db } from '../../server/supabase';
import type { Database } from '../../shared/database.types';
import { processSyllabus } from '../../server/syllabus/syllabus';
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

describe.skipIf(!supabaseUp)('a server that stops partway through a decision', () => {
  const SEMESTER = 'd0000000-0000-0000-0000-0000000000a2';
  const CLASS = 'd0000000-0000-0000-0000-0000000000c2';
  let service: Db;
  let jwt: string;

  const stopsAfterFirstWrite = () => {
    let writes = 0;
    return createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
      auth: { persistSession: false },
      global: {
        headers: { Authorization: `Bearer ${jwt}` },
        fetch: (url, init) => ((init?.method ?? 'GET') !== 'GET' && ++writes > 1 ? Promise.reject(new Error('server stopped')) : fetch(url, init)),
      },
    });
  };
  const queue = async (title: string) => (await service.from('review_items').insert({
    user_id: DEV_USER_ID, source: 'syllabus', class_id: CLASS, kind: 'coursework_new', external_key: `syllabus:${title}`, fingerprint: `syllabus:${title}`,
    payload: { title, kind: 'assignment', class_id: CLASS, due_at: '2027-04-01T03:59:00Z', duration_minutes: null },
  }).select('id').single().throwOnError()).data.id;
  const state = async (id: string, title: string) => ({
    status: (await service.from('review_items').select('status').eq('id', id).single().throwOnError()).data.status,
    onCalendar: (await service.from('coursework').select('id').eq('user_id', DEV_USER_ID).eq('title', title).throwOnError()).data.length,
  });

  beforeAll(async () => {
    service = createServiceClient();
    jwt = await accessToken(await signIn('dev@penciled.local'));
    await service.from('semesters').insert({ id: SEMESTER, user_id: DEV_USER_ID, name: 'Stops partway', start_date: '2027-01-07', end_date: '2027-04-30' }).throwOnError();
    await service.from('classes').insert({ id: CLASS, user_id: DEV_USER_ID, semester_id: SEMESTER, name: 'Stops partway', start_date: '2027-01-07', end_date: '2027-04-30' }).throwOnError();
  });
  afterAll(async () => {
    await service?.from('semesters').delete().eq('id', SEMESTER);
  });

  it('never leaves an approved item off the calendar', async () => {
    const id = await queue('Stopped essay');
    await decideReviews(stopsAfterFirstWrite(), DEV_USER_ID, 'approve', [id]);
    expect(await state(id, 'Stopped essay')).toEqual({ status: 'approved', onCalendar: 1 });
  });

  it('never leaves an undone item on the calendar', async () => {
    const id = await queue('Stopped undo');
    await decideReviews(createUserClient(jwt), DEV_USER_ID, 'approve', [id]);
    await decideReviews(stopsAfterFirstWrite(), DEV_USER_ID, 'undo', [id]);
    expect(await state(id, 'Stopped undo')).toEqual({ status: 'pending', onCalendar: 0 });
  });

  it('an undo whose write is refused leaves the item approved', async () => {
    const id = await queue('Refused undo');
    await decideReviews(createUserClient(jwt), DEV_USER_ID, 'approve', [id]);
    const { payload } = (await service.from('review_items').select('payload').eq('id', id).single().throwOnError()).data;
    await service.from('review_items').update({ payload: { ...(payload as object), undo: { coursework_id: 'not-an-id' } } }).eq('id', id).throwOnError();
    expect((await decideReviews(createUserClient(jwt), DEV_USER_ID, 'undo', [id])).failed).toHaveLength(1);
    expect(await state(id, 'Refused undo')).toEqual({ status: 'approved', onCalendar: 1 });
  });

  it('an undo of a rejection leaves an item that has since been approved', async () => {
    const id = await queue('Approved since');
    await decideReviews(createUserClient(jwt), DEV_USER_ID, 'approve', [id]);
    const { data } = await createUserClient(jwt).rpc('undo_review_item', { item_id: id, was: 'rejected' }).throwOnError();
    expect(data).toBe(false);
    expect(await state(id, 'Approved since')).toEqual({ status: 'approved', onCalendar: 1 });
  });

  it('office hours and teacher contact go in and come back out, leaving the rest of the class alone', async () => {
    const contact = async () => (await service.from('classes').select('teacher, teacher_email, teacher_phone').eq('id', CLASS).single().throwOnError()).data;
    const hours = async () => (await service.from('class_patterns').select('user_id, kind, weekdays, start_time, end_time, location').eq('class_id', CLASS).throwOnError()).data;
    await service.from('classes').update({ teacher: 'Dr. Rivera', teacher_phone: '555' }).eq('id', CLASS).throwOnError();
    const { data } = await service.from('review_items').insert([
      { user_id: DEV_USER_ID, source: 'syllabus', class_id: CLASS, kind: 'office_hours', payload: { weekdays: [2, 4], start_time: '14:00', end_time: '15:00', location: 'Room 12' } },
      { user_id: DEV_USER_ID, source: 'syllabus', class_id: CLASS, kind: 'teacher_contact', payload: { teacher: null, teacher_email: 'r@example.edu', teacher_phone: null } },
    ]).select('id').throwOnError();
    const ids = data.map((r) => r.id);
    expect(await decideReviews(createUserClient(jwt), DEV_USER_ID, 'approve', ids)).toMatchObject({ approved: 2, failed: [] });
    expect(await hours()).toEqual([{ user_id: DEV_USER_ID, kind: 'office_hours', weekdays: [2, 4], start_time: '14:00:00', end_time: '15:00:00', location: 'Room 12' }]);
    expect(await contact()).toEqual({ teacher: 'Dr. Rivera', teacher_email: 'r@example.edu', teacher_phone: '555' });
    expect(await decideReviews(createUserClient(jwt), DEV_USER_ID, 'undo', ids)).toMatchObject({ undone: 2, failed: [] });
    expect(await hours()).toEqual([]);
    expect(await contact()).toEqual({ teacher: 'Dr. Rivera', teacher_email: null, teacher_phone: '555' });
  });

  it('another user can neither change its coursework or class directly, nor file their own item under it', async () => {
    const other = await signIn('other@penciled.local');
    const id = await queue('Direct change');
    await decideReviews(createUserClient(jwt), DEV_USER_ID, 'approve', [id]);
    const { id: work } = (await service.from('coursework').select('id').eq('title', 'Direct change').eq('class_id', CLASS).single().throwOnError()).data;
    await other.rpc('change_coursework', { work_id: work, change: { title: 'stolen' } });
    await other.rpc('change_teacher', { of_class: CLASS, change: { teacher: 'stolen' } });
    expect((await service.from('coursework').select('title').eq('id', work).single().throwOnError()).data.title).toBe('Direct change');
    expect((await service.from('classes').select('teacher').eq('id', CLASS).single().throwOnError()).data.teacher).not.toBe('stolen');
    const theirs = (await other.from('review_items').insert({ source: 'syllabus', kind: 'coursework_new', payload: {} }).select('id').single().throwOnError()).data.id;
    const { error } = await other.rpc('approve_review_item', { item_id: theirs, new_payload: {}, change: { id: crypto.randomUUID(), class_id: CLASS, kind: 'exam', title: 'planted', due_at: '2027-04-01T03:59:00Z', is_completed: false } });
    expect(error).not.toBeNull();
    expect((await service.from('coursework').select('id').eq('title', 'planted').throwOnError()).data).toEqual([]);
    await other.from('review_items').delete().eq('id', theirs);
  });

  it('another user can neither approve nor undo it', async () => {
    const other = await signIn('other@penciled.local');
    const id = await queue('Not yours');
    await other.rpc('approve_review_item', { item_id: id, new_payload: {}, change: { title: 'stolen' } });
    expect(await state(id, 'Not yours')).toEqual({ status: 'pending', onCalendar: 0 });
    await decideReviews(createUserClient(jwt), DEV_USER_ID, 'approve', [id]);
    await other.rpc('undo_review_item', { item_id: id, was: 'approved' });
    expect(await state(id, 'Not yours')).toEqual({ status: 'approved', onCalendar: 1 });
  });
});

describe.skipIf(!supabaseUp)('a replacement syllabus', () => {
  const SEMESTER = 'd0000000-0000-0000-0000-0000000000a3';
  const CLASS = 'd0000000-0000-0000-0000-0000000000c3';
  let service: Db;
  let user: Db;

  const read = async (...lines: string[]) => {
    const path = `${DEV_USER_ID}/${CLASS}/replaced.pdf`;
    const file = new Blob([makePdf(['PHYS 1151 Physics - Spring 2027', ...lines]) as BlobPart], { type: 'application/pdf' });
    const { error } = await user.storage.from('syllabi').upload(path, file, { upsert: true });
    if (error) throw error;
    return processSyllabus(user, DEV_USER_ID, CLASS, path);
  };
  const pending = async () => (await service.from('review_items').select('*').eq('class_id', CLASS).eq('status', 'pending').order('created_at').throwOnError()).data;
  const approveAll = async () => decideReviews(user, DEV_USER_ID, 'approve', (await pending()).map((i) => i.id));
  const onCalendar = async () => (await service.from('coursework').select('title, due_at, duration_minutes').eq('class_id', CLASS).order('due_at').throwOnError()).data
    .map((c) => [c.title, new Date(c.due_at).toISOString(), c.duration_minutes]);

  beforeAll(async () => {
    service = createServiceClient();
    user = await signIn('dev@penciled.local');
    await service.from('semesters').insert({ id: SEMESTER, user_id: DEV_USER_ID, name: 'Replaced', start_date: '2027-01-07', end_date: '2027-04-30' }).throwOnError();
  });
  beforeEach(async () => {
    await service.from('classes').delete().eq('id', CLASS).throwOnError();
    await service.from('classes').insert({ id: CLASS, user_id: DEV_USER_ID, semester_id: SEMESTER, name: 'PHYS 1151 Physics', start_date: '2027-01-07', end_date: '2027-04-30' }).throwOnError();
  });
  afterAll(async () => {
    await service?.from('semesters').delete().eq('id', SEMESTER);
    await user?.storage.from('syllabi').remove([`${DEV_USER_ID}/${CLASS}/replaced.pdf`]);
  });

  it('offers a moved exam as a date change, and approving it moves the one on the calendar', async () => {
    await read('Midterm 1: February 18 at 6:00pm (90 minutes)');
    await approveAll();
    await read('Midterm 1: February 25 at 7:00pm (90 minutes)');
    const [change, ...rest] = await pending();
    expect(rest).toEqual([]);
    expect(change).toMatchObject({ kind: 'coursework_change', payload: { title: 'Midterm 1' }, previous: { title: 'Midterm 1', kind: 'exam' } });
    expect(await decideReviews(user, DEV_USER_ID, 'approve', [change.id])).toMatchObject({ approved: 1, failed: [] });
    expect(await onCalendar()).toEqual([['Midterm 1', '2027-02-26T00:00:00.000Z', 90]]);
    await decideReviews(user, DEV_USER_ID, 'undo', [change.id]);
    expect(await onCalendar()).toEqual([['Midterm 1', '2027-02-18T23:00:00.000Z', 90]]);
  });

  it('offers a new time on the same day, and a move back to the first date', async () => {
    await read('Midterm 1: February 18 at 6:00pm');
    await approveAll();
    await read('Midterm 1: February 18 at 8:00pm');
    await approveAll();
    expect(await onCalendar()).toEqual([['Midterm 1', '2027-02-19T01:00:00.000Z', null]]);
    await read('Midterm 1: February 18 at 6:00pm');
    await approveAll();
    expect(await onCalendar()).toEqual([['Midterm 1', '2027-02-18T23:00:00.000Z', null]]);
  });

  it('finds the exam after the student renames it', async () => {
    await read('Midterm 1: February 18 at 6:00pm');
    await approveAll();
    await service.from('coursework').update({ title: 'Scary midterm' }).eq('class_id', CLASS).throwOnError();
    await read('Midterm 1: February 25 at 6:00pm');
    await approveAll();
    expect(await onCalendar()).toEqual([['Scary midterm', '2027-02-25T23:00:00.000Z', null]]);
  });

  it('replaces a date still waiting in the Inbox instead of adding a second', async () => {
    await read('Midterm 1: February 18 at 6:00pm');
    await read('Midterm 1: February 25 at 6:00pm');
    expect((await pending()).map((i) => [i.kind, (i.payload as { due_at: string }).due_at])).toEqual([['coursework_new', '2027-02-25T23:00:00.000Z']]);
  });

  it('keeps a type the student corrected, and an evening time the new syllabus leaves out', async () => {
    await service.from('class_patterns').insert({ user_id: DEV_USER_ID, class_id: CLASS, kind: 'meeting', weekdays: [4], start_time: '14:00', end_time: '15:00' }).throwOnError();
    await read('Midterm 1: February 18 at 6:00pm');
    await approveAll();
    await service.from('coursework').update({ kind: 'quiz' }).eq('class_id', CLASS).throwOnError();
    await read('Midterm 1: February 25');
    await approveAll();
    expect(await onCalendar()).toEqual([['Midterm 1', '2027-02-25T23:00:00.000Z', null]]);
    expect((await service.from('coursework').select('kind').eq('class_id', CLASS).single().throwOnError()).data.kind).toBe('quiz');
  });

  it('asks nothing when the calendar already has the new date', async () => {
    await read('Midterm 1: February 18 at 6:00pm');
    await approveAll();
    await service.from('coursework').update({ due_at: '2027-02-25T23:00:00Z' }).eq('class_id', CLASS).throwOnError();
    await read('Midterm 1: February 25 at 6:00pm');
    expect(await pending()).toEqual([]);
  });

  it('marks a reworded title on the same day as a likely duplicate, but not a second item beside the first', async () => {
    await read('Midterm 1: February 18 at 6:00pm', 'Homework 3: due February 5');
    await approveAll();
    await read('Midterm Exam One: February 18 at 6:00pm', 'Homework 3: due February 5', 'Homework 4: due February 5');
    expect((await pending()).map((i) => [(i.payload as { title: string }).title, i.is_likely_duplicate]).sort()).toEqual([['Homework 4', false], ['Midterm Exam One', true]]);
  });

  it('leaves items that share a title alone', async () => {
    await read('Quiz: February 4', 'Quiz: February 11');
    await approveAll();
    await read('Quiz: February 4', 'Quiz: February 11', 'Quiz: February 18');
    expect((await pending()).map((i) => i.kind)).toEqual(['coursework_new']);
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
