import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GET } from '../../api/ics';
import { fixtureFeed } from '../../server/canvas/client-fixture.js';
import { syncCanvas } from '../../server/canvas/sync.js';
import { decideReviews } from '../../server/review/apply.js';
import { createServiceClient, createUserClient, type Db } from '../../server/supabase.js';
import { resetToken } from '../../server/tokens.js';
import { undoChanges } from '../../shared/quick-add-undo.js';
import { accessToken, DEV_USER_ID, signIn, supabaseUp } from './helpers.js';

const WEIGHTS = { assignment: 40, quiz: 10, exam: 50, project: 0 };

describe.skipIf(!supabaseUp)('grades: weights and scores', () => {
  let service: Db;
  let owner: Db;
  let other: Db;
  let classId: string;
  let workId: string;

  const stored = async () => {
    const [cls, work] = await Promise.all([
      service.from('classes').select('grade_weights').eq('id', classId).single().throwOnError(),
      service.from('coursework').select('score, title, is_completed').eq('id', workId).single().throwOnError(),
    ]);
    return { weights: cls.data.grade_weights, ...work.data };
  };

  beforeAll(async () => {
    service = createServiceClient();
    owner = createUserClient(await accessToken(await signIn('dev@penciled.local')));
    other = createUserClient(await accessToken(await signIn('other@penciled.local')));
    const semester = await service.from('semesters').select('id').eq('user_id', DEV_USER_ID).limit(1).single().throwOnError();
    const cls = await service.from('classes').insert({ user_id: DEV_USER_ID, semester_id: semester.data.id, name: 'GRAD 1000 Grades', start_date: '2027-01-04', end_date: '2027-04-30' }).select('id').single().throwOnError();
    classId = cls.data.id;
    const work = await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: classId, kind: 'assignment', title: 'Graded hw', due_at: '2027-02-02T04:59:00Z', canvas_assignment_id: 70001 }).select('id').single().throwOnError();
    workId = work.data.id;
    await owner.from('classes').update({ grade_weights: WEIGHTS }).eq('id', classId).throwOnError();
    await owner.from('coursework').update({ score: 87.5 }).eq('id', workId).throwOnError();
  });

  afterAll(async () => {
    if (!classId) return;
    await service.from('review_items').delete().eq('user_id', DEV_USER_ID).eq('source', 'canvas');
    await service.from('canvas_courses').delete().eq('user_id', DEV_USER_ID);
    await service.from('classes').delete().eq('id', classId).throwOnError();
  });

  it('stores them for the owner, and saving a score leaves the item not done', async () => {
    expect(await stored()).toEqual({ weights: WEIGHTS, score: 87.5, title: 'Graded hw', is_completed: false });
  });

  it('another user can neither read nor write them', async () => {
    expect((await other.from('classes').select('grade_weights').eq('id', classId)).data).toEqual([]);
    expect((await other.from('coursework').select('score').eq('id', workId)).data).toEqual([]);
    expect((await other.from('coursework').select('score').not('score', 'is', null).eq('class_id', classId)).data).toEqual([]);
    expect((await other.from('classes').update({ grade_weights: null }).eq('id', classId).select('id')).data).toEqual([]);
    expect((await other.from('coursework').update({ score: 1 }).eq('id', workId).select('id')).data).toEqual([]);
    expect((await stored()).score).toBe(87.5);
    expect((await stored()).weights).toEqual(WEIGHTS);
  });

  it('refuses a score outside 0 to 200 and weights that aren’t an object', async () => {
    for (const score of [-1, 200.5]) expect((await owner.from('coursework').update({ score }).eq('id', workId)).error?.code).toBe('23514');
    expect((await owner.from('classes').update({ grade_weights: [40, 60] }).eq('id', classId)).error?.code).toBe('23514');
  });

  it('a Canvas change approved and undone leaves the score alone', async () => {
    const { data: item } = await service.from('review_items').insert({
      user_id: DEV_USER_ID, source: 'canvas', kind: 'coursework_change', coursework_id: workId, class_id: classId,
      payload: { title: 'Graded hw, moved', due_at: '2027-02-09T04:59:00Z', kind: 'assignment' },
    }).select('id').single().throwOnError();
    expect(await decideReviews(owner, DEV_USER_ID, 'approve', [item!.id])).toMatchObject({ approved: 1, failed: [] });
    expect(await stored()).toMatchObject({ title: 'Graded hw, moved', score: 87.5, weights: WEIGHTS });
    expect(await decideReviews(owner, DEV_USER_ID, 'undo', [item!.id])).toMatchObject({ undone: 1, failed: [] });
    expect(await stored()).toMatchObject({ title: 'Graded hw', score: 87.5 });
  });

  it('a Canvas sync, a quick add change and a class edit leave them alone', async () => {
    await service.from('review_items').delete().eq('user_id', DEV_USER_ID).eq('source', 'canvas').throwOnError();
    await syncCanvas(service, DEV_USER_ID, fixtureFeed());
    const queued = await service.from('review_items').select('kind, status').eq('coursework_id', workId).throwOnError();
    expect(queued.data).toEqual([{ kind: 'coursework_change', status: 'pending' }]);
    expect((await stored()).score).toBe(87.5);
    expect(await undoChanges(owner, [{ undo: 'set', table: 'coursework', id: workId, values: { title: 'Renamed by quick add', is_completed: true, completed_at: '2027-02-01T00:00:00Z' } }])).toBeNull();
    await owner.from('classes').update({ name: 'GRAD 1000 Grades renamed', teacher: 'Dr. Ada' }).eq('id', classId).throwOnError();
    expect(await stored()).toEqual({ weights: WEIGHTS, score: 87.5, title: 'Renamed by quick add', is_completed: true });
  });

  it('keeps scores and weights out of the calendar feed', async () => {
    await service.from('coursework').update({ is_completed: false, completed_at: null }).eq('id', workId).throwOnError();
    const token = await resetToken(service, DEV_USER_ID, 'ics');
    const ics = (await (await GET(new Request(`http://localhost/api/ics?token=${encodeURIComponent(token)}`))).text()).replace(/\r\n /g, '');
    expect(ics).toContain('Renamed by quick add');
    expect(ics).not.toContain('87.5');
    expect(ics).not.toMatch(/score|grade_weights/i);
  });
});
