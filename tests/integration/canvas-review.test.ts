import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { fixtureFeed } from '../../server/canvas/client-fixture.js';
import { syncCanvas } from '../../server/canvas/sync.js';
import { decideReviews } from '../../server/review/apply.js';
import { createServiceClient, createUserClient, type Db } from '../../server/supabase.js';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time.js';
import { accessToken, CS_3500_ID, DEV_USER_ID, MATH_2331_ID, signIn, supabaseUp } from './helpers.js';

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
    user = createUserClient(await accessToken(await signIn('dev@penciled.local')));
  });
  afterAll(async () => service && clean(service));

  it('first sync queues every dated item of matched courses, writes nothing to the calendar', async () => {
    const result = await syncCanvas(service, DEV_USER_ID, fixtureFeed());
    expect(result).toEqual({ connected: true, newItems: 8, changedItems: 0, unmatchedCourses: 1 });
    expect(await canvasCoursework()).toEqual([]);
    const { data: courses } = await service.from('canvas_courses').select('name, class_id').eq('user_id', DEV_USER_ID).order('canvas_course_id');
    expect(courses!.map((c) => !!c.class_id)).toEqual([true, true, true, false]); // matched by course code; orientation unmatched
  });

  it('second sync finds nothing new', async () => {
    expect(await syncCanvas(service, DEV_USER_ID, fixtureFeed())).toMatchObject({ newItems: 0, changedItems: 0 });
  });

  it('approve all (one edited) puts them on the calendar, typed by name, linked to Canvas', async () => {
    const items = await pending();
    const hw7 = items.find((i) => (i.payload as { title: string }).title.startsWith('Homework 7'))!;
    const res = await decideReviews(user, DEV_USER_ID, 'approve', items.map((i) => i.id), { [hw7.id]: { title: 'HW7 MVC', class_id: MATH_2331_ID } });
    expect(res).toEqual({ approved: 8, rejected: 0, undone: 0, failed: [] });
    const cw = await canvasCoursework();
    expect(cw).toHaveLength(8);
    expect(cw.find((c) => c.canvas_assignment_id === 70005)!.is_completed).toBe(true); // already past due
    expect(cw.find((c) => c.canvas_assignment_id === 70002)!.is_completed).toBe(false);
    expect(cw.find((c) => c.canvas_assignment_id === 70001)).toMatchObject({ title: 'HW7 MVC', class_id: MATH_2331_ID });
    expect(cw.find((c) => c.canvas_assignment_id === 70002)!.canvas_url).toBe('https://northeastern.instructure.com/courses/9101/assignments/70002');
    expect(cw.find((c) => c.canvas_assignment_id === 70003)!.kind).toBe('quiz');
    expect(cw.find((c) => c.canvas_assignment_id === 70004)!.kind).toBe('exam');
  });

  it('a change goes to review; rejecting it keeps it hidden on the next sync', async () => {
    const moved = fixtureFeed({ 70002: { due: '2027-01-05T04:59:00Z' } });
    expect(await syncCanvas(service, DEV_USER_ID, moved)).toMatchObject({ newItems: 0, changedItems: 1 });
    const [change] = await pending();
    expect(change.kind).toBe('coursework_change');
    expect(await decideReviews(user, DEV_USER_ID, 'reject', [change.id])).toMatchObject({ rejected: 1 });
    expect(await syncCanvas(service, DEV_USER_ID, moved)).toMatchObject({ changedItems: 0 });
  });

  it('approving a later change updates the calendar item', async () => {
    await syncCanvas(service, DEV_USER_ID, fixtureFeed({ 70002: { due: '2027-01-06T04:59:00Z' } }));
    const [change] = await pending();
    await decideReviews(user, DEV_USER_ID, 'approve', [change.id]);
    const lab = (await canvasCoursework()).find((c) => c.canvas_assignment_id === 70002)!;
    expect(lab.due_at).toBe('2027-01-06T04:59:00+00:00');
  });

  it('undo reverses approvals and rejections and puts the items back in the list', async () => {
    const { data: decided } = await service.from('review_items').select('*').eq('user_id', DEV_USER_ID).eq('source', 'canvas').in('status', ['approved', 'rejected']);
    const added = decided!.find((i) => i.kind === 'coursework_new' && i.external_key === 'canvas:70001')!;
    const rejected = decided!.find((i) => i.status === 'rejected')!;
    const changed = decided!.find((i) => i.kind === 'coursework_change' && i.status === 'approved')!;
    const ids = [added.id, rejected.id, changed.id];

    expect(await decideReviews(user, DEV_USER_ID, 'undo', ids)).toEqual({ approved: 0, rejected: 0, undone: 3, failed: [] });
    const cw = await canvasCoursework();
    expect(cw.find((c) => c.canvas_assignment_id === 70001)).toBeUndefined();
    const lab = cw.find((c) => c.canvas_assignment_id === 70002)!;
    expect(new Date(lab.due_at).getTime()).toBe(new Date((changed.previous as { due_at: string }).due_at).getTime());
    const back = (await pending()).filter((i) => ids.includes(i.id));
    expect(back).toHaveLength(3);
    expect(back.every((i) => i.decided_at === null && !('undo' in (i.payload as object)))).toBe(true);

    // Undoing again does nothing: the items are pending now.
    expect(await decideReviews(user, DEV_USER_ID, 'undo', ids)).toMatchObject({ undone: 0, failed: [] });
  });
});

describe.skipIf(!supabaseUp)('Canvas exams and quizzes on a class day take the class slot', () => {
  let service: Db;
  let user: Db;
  const NY = 'America/New_York';
  // The next date (after tomorrow) with this weekday; CS 3500 meets Mon and Thu 11:45–1:25, Wed 2:50–4:30.
  const next = (weekday: number) => {
    let d = addDays(todayIn(NY), 2);
    while (weekdayOf(d) !== weekday) d = addDays(d, 1);
    return d;
  };
  const [mon, sat] = [next(1), next(6)];
  const pending = async () => (await service.from('review_items').select('*').eq('user_id', DEV_USER_ID).eq('source', 'canvas').eq('status', 'pending')).data!;
  const item = async (id: number) => (await service.from('coursework').select('due_at, duration_minutes').eq('user_id', DEV_USER_ID).eq('canvas_assignment_id', id).single()).data!;
  const at = (date: string, time: string) => zonedToUtc(date, time, NY).getTime();

  beforeAll(async () => {
    service = createServiceClient();
    await clean(service);
    user = createUserClient(await accessToken(await signIn('dev@penciled.local')));
  });
  afterAll(async () => service && clean(service));

  it('a quiz due 11:59pm on a class day starts with the class; an exam on a day without class keeps its time', async () => {
    await syncCanvas(service, DEV_USER_ID, fixtureFeed({ 70003: { due: zonedToUtc(mon, '23:59', NY).toISOString() }, 70004: { due: zonedToUtc(sat, '12:00', NY).toISOString() } }));
    expect(await decideReviews(user, DEV_USER_ID, 'approve', (await pending()).map((i) => i.id))).toMatchObject({ failed: [] });
    const quiz = await item(70003);
    expect(new Date(quiz.due_at).getTime()).toBe(at(mon, '11:45'));
    expect(quiz.duration_minutes).toBeNull();
    const exam = await item(70004);
    expect([new Date(exam.due_at).getTime(), exam.duration_minutes]).toEqual([at(sat, '12:00'), null]);
  });

  it('an approved change onto a class day takes the class slot; undo puts it back', async () => {
    await syncCanvas(service, DEV_USER_ID, fixtureFeed({
      70003: { due: zonedToUtc(mon, '23:59', NY).toISOString() }, 70004: { due: zonedToUtc(mon, '17:00', NY).toISOString() },
    }));
    const [change] = await pending();
    expect(change.kind).toBe('coursework_change');
    await decideReviews(user, DEV_USER_ID, 'approve', [change.id]);
    const exam = await item(70004);
    expect([new Date(exam.due_at).getTime(), exam.duration_minutes]).toEqual([at(mon, '11:45'), 100]);

    await decideReviews(user, DEV_USER_ID, 'undo', [change.id]);
    const back = await item(70004);
    expect([new Date(back.due_at).getTime(), back.duration_minutes]).toEqual([at(sat, '12:00'), null]);
  });

  it('a change that moves an exam out of its class slot drops the slot’s length', async () => {
    const [change] = await pending(); // the Monday change, back in the list after undo
    await decideReviews(user, DEV_USER_ID, 'approve', [change.id]);
    expect((await item(70004)).duration_minutes).toBe(100);
    await syncCanvas(service, DEV_USER_ID, fixtureFeed({
      70003: { due: zonedToUtc(mon, '23:59', NY).toISOString() }, 70004: { due: zonedToUtc(sat, '13:00', NY).toISOString() },
    }));
    const [off] = await pending();
    await decideReviews(user, DEV_USER_ID, 'approve', [off.id]);
    const exam = await item(70004);
    expect([new Date(exam.due_at).getTime(), exam.duration_minutes]).toEqual([at(sat, '13:00'), null]);
  });

  it('editing only the type or title in review still takes the class slot', async () => {
    await clean(service);
    await syncCanvas(service, DEV_USER_ID, fixtureFeed({ 70001: { due: zonedToUtc(mon, '23:59', NY).toISOString() } }));
    const hw = (await pending()).find((i) => i.external_key === 'canvas:70001')!;
    // The editor sends the whole payload back, unchanged due time included.
    const edit = { ...(hw.payload as Record<string, unknown>), kind: 'quiz', title: 'Quiz on MVC' };
    expect(await decideReviews(user, DEV_USER_ID, 'approve', [hw.id], { [hw.id]: edit })).toMatchObject({ approved: 1, failed: [] });
    expect(new Date((await item(70001)).due_at).getTime()).toBe(at(mon, '11:45'));
  });

  it('moving only the date in review onto a class day takes the class slot', async () => {
    const lab = (await pending()).find((i) => i.external_key === 'canvas:70002')!;
    // Lab 9 (due 11:59pm), made a quiz and moved to Monday in review; the time of day is untouched.
    const due = new Date(zonedToUtc(mon, '23:59', NY));
    const edit = { ...(lab.payload as Record<string, unknown>), kind: 'quiz', due_at: due.toISOString() };
    expect(await decideReviews(user, DEV_USER_ID, 'approve', [lab.id], { [lab.id]: edit })).toMatchObject({ approved: 1, failed: [] });
    expect(new Date((await item(70002)).due_at).getTime()).toBe(at(mon, '11:45'));
  });
});

describe.skipIf(!supabaseUp)('Canvas syncs that overlap', () => {
  let service: Db;

  beforeAll(async () => {
    service = createServiceClient();
    await clean(service);
  });
  afterAll(async () => service && clean(service));

  it('two syncs at once queue each new item once', async () => {
    let inserted = 0;
    let release = () => {};
    const bothRead = new Promise<void>((resolve) => (release = resolve));
    let waiting = 0;
    const racing = {
      from: (table: string) => {
        const query = service.from(table as 'review_items');
        if (table !== 'review_items') return query;
        const insert = query.insert.bind(query);
        return Object.assign(query, {
          insert: (rows: Parameters<typeof insert>[0]) => {
            inserted += Array.isArray(rows) ? rows.length : 1;
            if (++waiting === 2) release();
            return {
              select: (columns: string) => bothRead.then(() => insert(rows).select(columns)),
              then: (ok: (v: unknown) => unknown, fail: (e: unknown) => unknown) => bothRead.then(() => insert(rows)).then(ok, fail),
            };
          },
        });
      },
    } as unknown as Db;
    await Promise.all([syncCanvas(racing, DEV_USER_ID, fixtureFeed()), syncCanvas(racing, DEV_USER_ID, fixtureFeed())]);
    expect(inserted).toBe(16);
    const { data } = await service.from('review_items').select('external_key').eq('user_id', DEV_USER_ID).eq('source', 'canvas').eq('status', 'pending');
    expect(data).toHaveLength(8);
    expect(new Set(data!.map((r) => r.external_key)).size).toBe(8);
  });
});

describe.skipIf(!supabaseUp)('Matching a Canvas course to another class', () => {
  let service: Db;

  beforeAll(async () => {
    service = createServiceClient();
    await clean(service);
  });
  afterAll(async () => service && clean(service));

  it('moves its items still waiting in the Inbox to that class', async () => {
    const waiting = async () => (await service.from('review_items').select('id, external_key, class_id, payload')
      .eq('user_id', DEV_USER_ID).eq('source', 'canvas').eq('status', 'pending').order('external_key').throwOnError()).data!;
    await syncCanvas(service, DEV_USER_ID, fixtureFeed());
    const before = await waiting();
    const course = (await service.from('canvas_courses').select('id').eq('user_id', DEV_USER_ID).eq('class_id', CS_3500_ID).single().throwOnError()).data!;
    const moving = before.filter((r) => r.class_id === CS_3500_ID).map((r) => r.external_key);
    expect(moving.length).toBeGreaterThan(0);

    await service.from('canvas_courses').update({ class_id: MATH_2331_ID }).eq('id', course.id).throwOnError();
    expect(await syncCanvas(service, DEV_USER_ID, fixtureFeed())).toMatchObject({ newItems: 0, changedItems: 0 });

    const after = await waiting();
    expect(after.map((r) => r.id)).toEqual(before.map((r) => r.id));
    const moved = after.filter((r) => moving.includes(r.external_key));
    const wanted = before.filter((r) => moving.includes(r.external_key))
      .map((r) => ({ ...r, class_id: MATH_2331_ID, payload: { ...(r.payload as object), class_id: MATH_2331_ID } }));
    expect(moved).toEqual(wanted);
  });
});

describe.skipIf(!supabaseUp)('A whole semester of Canvas work waiting in the Inbox', () => {
  const COUNT = 230;
  let service: Db;
  let user: Db;
  const waiting = async () => (await service.from('review_items').select('id, class_id, payload').eq('user_id', DEV_USER_ID).eq('source', 'canvas').eq('status', 'pending').throwOnError()).data!;
  const waitingIds = async () => (await waiting()).map((r) => r.id);
  const semesterFeed = (due: string) => {
    const assignments = Array.from({ length: COUNT }, (_, i) => [
      'BEGIN:VEVENT', `DTSTART:${due}`, `SUMMARY:Reading ${i} [CS 3500]`,
      `URL;VALUE=URI:https://northeastern.instructure.com/calendar?include_contexts=course_9101&month=01&year=2027#assignment_${80000 + i}`, 'END:VEVENT',
    ].join('\r\n'));
    return ['BEGIN:VCALENDAR', ...assignments, 'END:VCALENDAR', ''].join('\r\n');
  };

  beforeAll(async () => {
    service = createServiceClient();
    await clean(service);
    user = createUserClient(await accessToken(await signIn('dev@penciled.local')));
  });
  afterAll(async () => service && clean(service));

  it('syncs again after every due date changes', async () => {
    await syncCanvas(service, DEV_USER_ID, semesterFeed('20270105T045900Z'));
    expect(await syncCanvas(service, DEV_USER_ID, semesterFeed('20270106T045900Z'))).toMatchObject({ newItems: COUNT });
    const items = await waiting();
    expect(items).toHaveLength(COUNT);
    expect(new Set(items.map((i) => (i.payload as { due_at: string }).due_at))).toEqual(new Set(['2027-01-06T04:59:00.000Z']));
  });

  it('moves it all when its course is matched to another class', async () => {
    await service.from('canvas_courses').update({ class_id: MATH_2331_ID }).eq('user_id', DEV_USER_ID).throwOnError();
    await syncCanvas(service, DEV_USER_ID, semesterFeed('20270106T045900Z'));
    const items = await waiting();
    expect(items).toHaveLength(COUNT);
    expect(new Set(items.map((i) => i.class_id))).toEqual(new Set([MATH_2331_ID]));
  });

  it('approves, undoes and rejects it all at once', async () => {
    const ids = await waitingIds();
    expect(ids).toHaveLength(COUNT);
    expect(await decideReviews(user, DEV_USER_ID, 'approve', ids)).toMatchObject({ approved: COUNT, failed: [] });
    expect(await decideReviews(user, DEV_USER_ID, 'undo', ids)).toMatchObject({ undone: COUNT, failed: [] });
    expect(await decideReviews(user, DEV_USER_ID, 'reject', ids)).toMatchObject({ rejected: COUNT, failed: [] });
    expect(await waitingIds()).toEqual([]);
  });
});
