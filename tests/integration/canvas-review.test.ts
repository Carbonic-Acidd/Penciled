import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CanvasAssignment, CanvasClient } from '../../server/canvas/client';
import { fixtureClient } from '../../server/canvas/client-fixture';
import { syncCanvas } from '../../server/canvas/sync';
import { decideReviews } from '../../server/review/apply';
import { createServiceClient, createUserClient, type Db } from '../../server/supabase';
import { accessToken, DEV_USER_ID, signIn, supabaseUp } from './helpers';

/** Fixture Canvas with per-assignment overrides, to simulate changes and submissions. */
function tweaked(overrides: Record<number, Partial<CanvasAssignment>>): CanvasClient {
  const base = fixtureClient();
  return {
    listCourses: base.listCourses,
    listAssignments: async (id) => (await base.listAssignments(id)).map((a) => ({ ...a, ...overrides[a.id] })),
  };
}

async function clean(service: Db) {
  await service.from('review_items').delete().eq('user_id', DEV_USER_ID).eq('source', 'canvas');
  await service.from('coursework').delete().eq('user_id', DEV_USER_ID).not('canvas_assignment_id', 'is', null);
  await service.from('canvas_courses').delete().eq('user_id', DEV_USER_ID);
}

describe.skipIf(!supabaseUp)('Canvas sync → review list → calendar', () => {
  let service: Db;
  let user: Db;
  const pending = async () => (await service.from('review_items').select('*').eq('user_id', DEV_USER_ID).eq('source', 'canvas').eq('status', 'pending')).data!;
  const canvasCoursework = async () => (await service.from('coursework').select('*').eq('user_id', DEV_USER_ID).not('canvas_assignment_id', 'is', null)).data!;

  beforeAll(async () => {
    service = createServiceClient();
    await clean(service);
    user = createUserClient(await accessToken(await signIn('dev@stayahead.local')));
  });
  afterAll(async () => service && clean(service));

  it('first sync queues every dated item of matched courses, writes nothing to the calendar', async () => {
    const result = await syncCanvas(service, DEV_USER_ID, fixtureClient());
    expect(result).toEqual({ connected: true, newItems: 8, changedItems: 0, completed: 0, unmatchedCourses: 1 });
    expect(await canvasCoursework()).toEqual([]);
    const { data: courses } = await service.from('canvas_courses').select('name, class_id').eq('user_id', DEV_USER_ID).order('canvas_course_id');
    expect(courses!.map((c) => !!c.class_id)).toEqual([true, true, true, false]); // matched by course code; orientation unmatched
  });

  it('second sync finds nothing new', async () => {
    expect(await syncCanvas(service, DEV_USER_ID, fixtureClient())).toMatchObject({ newItems: 0, changedItems: 0 });
  });

  it('approve all (one edited) puts them on the calendar; submitted items arrive completed', async () => {
    const items = await pending();
    const hw7 = items.find((i) => (i.payload as { title: string }).title.startsWith('Homework 7'))!;
    const res = await decideReviews(user, DEV_USER_ID, 'approve', items.map((i) => i.id), { [hw7.id]: { title: 'HW7 MVC', class_id: 'c0000000-0000-0000-0000-000000000002' } });
    expect(res).toEqual({ approved: 8, rejected: 0, failed: [] });
    const cw = await canvasCoursework();
    expect(cw).toHaveLength(8);
    expect(cw.find((c) => c.canvas_assignment_id === 70001)).toMatchObject({ title: 'HW7 MVC', class_id: 'c0000000-0000-0000-0000-000000000002' });
    expect(cw.find((c) => c.canvas_assignment_id === 70005)!.is_completed).toBe(true);
    expect(cw.find((c) => c.canvas_assignment_id === 70003)!.kind).toBe('quiz');
    expect(cw.find((c) => c.canvas_assignment_id === 70004)!.kind).toBe('exam');
  });

  it('a change goes to review; rejecting it keeps it hidden on the next sync', async () => {
    const moved = tweaked({ 70002: { due_at: '2027-01-05T04:59:00Z' } });
    expect(await syncCanvas(service, DEV_USER_ID, moved)).toMatchObject({ newItems: 0, changedItems: 1 });
    const [change] = await pending();
    expect(change.kind).toBe('coursework_change');
    expect(await decideReviews(user, DEV_USER_ID, 'reject', [change.id])).toMatchObject({ rejected: 1 });
    expect(await syncCanvas(service, DEV_USER_ID, moved)).toMatchObject({ changedItems: 0 });
  });

  it('approving a later change updates the calendar item', async () => {
    await syncCanvas(service, DEV_USER_ID, tweaked({ 70002: { due_at: '2027-01-06T04:59:00Z' } }));
    const [change] = await pending();
    await decideReviews(user, DEV_USER_ID, 'approve', [change.id]);
    const lab = (await canvasCoursework()).find((c) => c.canvas_assignment_id === 70002)!;
    expect(lab.due_at).toBe('2027-01-06T04:59:00+00:00');
  });

  it('submitting in Canvas completes the calendar item directly', async () => {
    const res = await syncCanvas(service, DEV_USER_ID, tweaked({
      70002: { due_at: '2027-01-06T04:59:00Z' },
      70101: { submission: { workflow_state: 'submitted', submitted_at: new Date().toISOString() } },
    }));
    expect(res).toMatchObject({ completed: 1, newItems: 0, changedItems: 0 });
    expect((await canvasCoursework()).find((c) => c.canvas_assignment_id === 70101)!.is_completed).toBe(true);
  });
});
