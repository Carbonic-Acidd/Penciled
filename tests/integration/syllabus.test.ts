import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST } from '../../api/syllabus';
import { createServiceClient, type Db } from '../../server/supabase';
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
    const user = await signIn('dev@stayahead.local');
    jwt = await accessToken(user);
    // Upload as the user (storage RLS), and put a Canvas exam on the Midterm 2 date.
    const up = await user.storage.from('syllabi').upload(path, new Blob([makePdf(SAMPLE_SYLLABUS) as BlobPart], { type: 'application/pdf' }), { upsert: true });
    if (up.error) throw up.error;
    await service.from('coursework').insert({
      user_id: DEV_USER_ID, class_id: CLASS_ID, kind: 'exam', title: 'Midterm Exam 2', due_at: '2027-03-25T22:00:00Z', source: 'canvas', canvas_assignment_id: 880001,
    });
  });

  afterAll(async () => {
    if (!service) return;
    await service.from('semesters').delete().eq('id', SEMESTER_ID); // cascades to the class, its coursework and review items
    await service.storage.from('syllabi').remove([path]);
  });

  it('queues exams, office hours and contact for review, tagging the Canvas duplicate', async () => {
    const res = await call({ classId: CLASS_ID, path });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ exams: 3, officeHours: 1, contact: true, duplicates: 1, skipped: 0 });
    const { data: items } = await service.from('review_items').select('kind, payload, is_likely_duplicate, status, duplicate_of_coursework_id').eq('user_id', DEV_USER_ID).eq('class_id', CLASS_ID).eq('source', 'syllabus');
    expect(items!.every((i) => i.status === 'pending')).toBe(true);
    const dupes = items!.filter((i) => i.is_likely_duplicate);
    expect(dupes.map((i) => (i.payload as { title: string }).title)).toEqual(['Midterm 2']);
    expect(dupes[0].duplicate_of_coursework_id).not.toBeNull();
    expect(items!.map((i) => i.kind).sort()).toEqual(['coursework_new', 'coursework_new', 'coursework_new', 'office_hours', 'teacher_contact']);
    const contact = items!.find((i) => i.kind === 'teacher_contact')!.payload;
    expect(contact).toMatchObject({ teacher: 'Dr. Priya Patel', teacher_email: 'p.patel@northeastern.edu' });
    // Nothing reached the calendar.
    const { data: cw } = await service.from('coursework').select('id').eq('user_id', DEV_USER_ID).eq('class_id', CLASS_ID).eq('source', 'syllabus');
    expect(cw).toEqual([]);
  });

  it('does not queue the same findings twice', async () => {
    const res = await call({ classId: CLASS_ID, path });
    expect(await res.json()).toMatchObject({ skipped: 5 });
  });

  it('refuses a path outside the class folder', async () => {
    const res = await call({ classId: CLASS_ID, path: `${DEV_USER_ID}/other-class/x.pdf` });
    expect(res.status).toBe(400);
  });

  it('another user cannot read this user’s syllabus', async () => {
    const other = await accessToken(await signIn('other@stayahead.local'));
    const res = await call({ classId: CLASS_ID, path }, other);
    expect(res.status).toBe(400); // path isn't in the caller's folder
  });
});

describe('syllabus duplicate tagging', () => {
  it('flags only the exam on the Canvas exam’s date', async () => {
    const { findDuplicate } = await import('../../server/syllabus/syllabus');
    const canvas = [{ date: '2027-03-25', title: 'Midterm Exam 2', courseworkId: 'cw' }];
    expect(findDuplicate('2027-03-25', canvas)?.courseworkId).toBe('cw');
    expect(findDuplicate('2027-02-18', canvas)).toBeUndefined();
  });
});
