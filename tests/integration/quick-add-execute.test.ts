import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadSnapshot, type Snapshot } from '../../server/quick-add/context';
import { execute } from '../../server/quick-add/execute';
import { createServiceClient, type Db } from '../../server/supabase';
import type { QuickAddAddPlan, QuickAddDonePlan, QuickAddEditPlan, QuickAddPlan, QuickAddUndonePlan } from '../../shared/quick-add';
import { EVERY_WEEK, undoByDay, undoChanges } from '../../shared/quick-add-undo';
import { addDays, todayIn, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, OTHER_USER_ID, signIn, supabaseUp } from './helpers';

const TZ = 'America/New_York';
const SEMESTER = 'a0000000-0000-0000-0000-000000000001';
const MARK = 'Quokka';

describe.skipIf(!supabaseUp)('quick add: writing a batch and taking it back', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const today = todayIn(TZ);
  const day = (n: number) => addDays(today, n);
  const at = (n: number, time: string) => zonedToUtc(day(n), time, TZ).toISOString();
  const iso = (value: string | null) => (value ? new Date(value).toISOString() : value);
  let classId = '';
  let weekly = '';
  let oneOff = '';
  let finished = '';
  let project = '';
  let homework = '';

  async function insertEvent(values: { title: string; starts_at: string; repeat?: string; weekdays?: number[]; is_completed?: boolean; completed_at?: string }) {
    const { data, error } = await service.from('events').insert({ user_id: DEV_USER_ID, color: '#123456', ...values }).select('id').single();
    if (error) throw error;
    return data.id;
  }
  async function insertWork(title: string, kind: string) {
    const { data, error } = await service.from('coursework')
      .insert({ user_id: DEV_USER_ID, class_id: classId, title, kind, due_at: at(3, '23:59'), source: 'canvas' }).select('id').single();
    if (error) throw error;
    return data.id;
  }
  const completions = async () => {
    const { data } = await service.from('occurrence_completions').select('class_id, event_id, occurrence_date, occurrence_time').eq('user_id', DEV_USER_ID).or(`class_id.eq.${classId},event_id.eq.${weekly}`).order('occurrence_date');
    return (data ?? []).map((r) => [r.class_id ? 'class' : 'event', r.occurrence_date, r.occurrence_time]);
  };
  const rows = async () => {
    const [events, work] = await Promise.all([
      service.from('events').select('title, starts_at, duration_minutes, location, color, repeat, weekdays, repeat_until, is_completed, completed_at, is_edited').eq('user_id', DEV_USER_ID).like('title', `${MARK}%`).order('title'),
      service.from('coursework').select('title, kind, due_at, progress, is_completed, completed_at, is_edited').eq('user_id', DEV_USER_ID).like('title', `${MARK}%`).order('title'),
    ]);
    return { events: events.data!, work: work.data! };
  };
  const snapshot = () => loadSnapshot(service, DEV_USER_ID, new Date());

  const addEvent = (title: string, extra: Partial<QuickAddAddPlan> = {}): QuickAddAddPlan => ({
    action: 'add', type: 'event', title, kind: 'event', date: day(1), time: '15:00', startsAt: at(1, '15:00'), durationMinutes: 45, location: 'Snell', color: '#abcdef', class: null, filled: ['time'], summary: title, ...extra,
  });
  const addWork = (title: string): QuickAddAddPlan => addEvent(title, { type: 'coursework', kind: 'assignment', startsAt: at(2, '23:59'), date: day(2), durationMinutes: null, location: null, color: null, class: { id: classId, name: `${MARK} class` }, filled: [] });
  const done = (type: QuickAddDonePlan['type'], id: string, n: number, extra: Partial<QuickAddDonePlan> = {}): QuickAddDonePlan => ({
    action: 'done', type, id, title: MARK, date: day(n), startsAt: at(n, '08:00'), perOccurrence: false, summary: 'done', ...extra,
  });
  const classDone = (n: number) => done('class', classId, n, { perOccurrence: true, times: ['08:00'] });

  beforeAll(async () => {
    const { data, error } = await service.from('classes')
      .insert({ user_id: DEV_USER_ID, semester_id: SEMESTER, name: `${MARK} class`, color: '#0a0b0c', start_date: day(-60), end_date: day(300) })
      .select('id').single();
    if (error) throw error;
    classId = data.id;
    const pattern = await service.from('class_patterns').insert({ user_id: DEV_USER_ID, class_id: classId, weekdays: [0, 1, 2, 3, 4, 5, 6], start_time: '08:00', end_time: '09:00' });
    if (pattern.error) throw pattern.error;
  });

  const fixtures = async () => {
    weekly = await insertEvent({ title: `${MARK} weekly`, starts_at: at(-7, '18:00'), repeat: 'weekly', weekdays: [0, 1, 2, 3, 4, 5, 6] });
    oneOff = await insertEvent({ title: `${MARK} dentist`, starts_at: at(2, '15:00') });
    finished = await insertEvent({ title: `${MARK} finished`, starts_at: at(-1, '15:00'), is_completed: true, completed_at: '2026-01-02T03:04:05.000Z' });
    project = await insertWork(`${MARK} project`, 'project');
    homework = await insertWork(`${MARK} homework`, 'assignment');
  };
  afterEach(async () => {
    await service.from('occurrence_completions').delete().eq('class_id', classId);
    await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${MARK}%`);
    await service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', `${MARK}%`);
  });
  afterAll(async () => {
    if (classId) await service.from('classes').delete().eq('id', classId);
  });

  async function everyKind(): Promise<{ plans: QuickAddPlan[]; snap: Snapshot }> {
    await fixtures();
    const { data: had, error } = await service.from('occurrence_completions')
      .insert({ user_id: DEV_USER_ID, class_id: classId, occurrence_date: day(-1), occurrence_time: '08:00' }).select('id').single();
    if (error) throw error;
    const undone = (type: QuickAddUndonePlan['type'], id: string, n: number, extra: Partial<QuickAddUndonePlan> = {}): QuickAddUndonePlan => ({
      ...done(type, id, n), action: 'undone', ...extra,
    });
    const move: QuickAddEditPlan = {
      action: 'move', type: 'event', id: oneOff, title: `${MARK} dentist`, date: day(4), startsAt: at(4, '15:00'),
      set: { starts_at: at(4, '15:00') }, before: { starts_at: at(2, '15:00') }, summary: 'Moved',
    };
    const progress: QuickAddEditPlan = {
      action: 'update', type: 'coursework', id: project, title: `${MARK} project`, date: day(3), startsAt: at(3, '23:59'),
      set: { progress: 50, is_edited: true }, before: { progress: null, is_edited: false }, summary: 'Half',
    };
    return {
      snap: await snapshot(),
      plans: [
        addEvent(`${MARK} lunch`),
        addEvent(`${MARK} gym`, { repeat: { weekdays: [1, 3], until: day(30) }, color: null, location: null }),
        addWork(`${MARK} added work`),
        classDone(1), classDone(2), classDone(3),
        done('event', weekly, 1, { perOccurrence: true }),
        done('event', oneOff, 2),
        done('coursework', homework, 3),
        undone('class', classId, -1, { perOccurrence: true, times: ['08:00'], completionIds: [had.id] }),
        undone('event', finished, -1),
        move,
        progress,
      ],
    };
  }

  async function expectWritten() {
    const { events, work } = await rows();
    const event = (name: string) => events.find((e) => e.title === `${MARK} ${name}`)!;
    const task = (name: string) => work.find((w) => w.title === `${MARK} ${name}`)!;
    expect(event('lunch')).toMatchObject({ repeat: 'once', weekdays: [], repeat_until: null, duration_minutes: 45, location: 'Snell', color: '#abcdef' });
    expect(event('gym')).toMatchObject({ repeat: 'weekly', weekdays: [1, 3], repeat_until: day(30), location: null });
    expect(task('added work')).toMatchObject({ kind: 'assignment', is_completed: false });
    expect(event('dentist').is_completed).toBe(true);
    expect(iso(event('dentist').starts_at)).toBe(at(4, '15:00'));
    expect(event('finished')).toMatchObject({ is_completed: false, completed_at: null });
    expect(task('homework').is_completed).toBe(true);
    expect(task('project')).toMatchObject({ progress: 50, is_edited: true });
    const marked = await completions();
    expect(marked.map((r) => r.join(' ')).sort()).toEqual(
      [`class ${day(1)} 08:00:00`, `class ${day(2)} 08:00:00`, `class ${day(3)} 08:00:00`, `event ${day(1)} `].sort(),
    );
  }

  async function expectAsBefore() {
    const { events, work } = await rows();
    expect(events.map((e) => e.title)).toEqual(['dentist', 'finished', 'weekly'].map((n) => `${MARK} ${n}`));
    expect(work.map((w) => w.title)).toEqual(['homework', 'project'].map((n) => `${MARK} ${n}`));
    expect(events[0]).toMatchObject({ is_completed: false, completed_at: null });
    expect(iso(events[0].starts_at)).toBe(at(2, '15:00'));
    expect(events[1].is_completed).toBe(true);
    expect(iso(events[1].completed_at)).toBe('2026-01-02T03:04:05.000Z');
    expect(work[0]).toMatchObject({ is_completed: false, completed_at: null });
    expect(work[1]).toMatchObject({ progress: null, is_edited: false, is_completed: false });
    expect(await completions()).toEqual([['class', day(-1), '08:00:00']]);
  }

  it('writes every kind of change, one item each, and one undo puts it all back', async () => {
    const { plans, snap } = await everyKind();
    const { items, undo } = await execute(service, DEV_USER_ID, plans, snap);
    await expectWritten();

    expect(items.map((i) => [i.action, i.type])).toEqual([
      ['add', 'event'], ['add', 'event'], ['add', 'coursework'], ['done', 'class'], ['done', 'class'], ['done', 'class'], ['done', 'event'], ['done', 'event'], ['done', 'coursework'], ['undone', 'class'], ['undone', 'event'], ['move', 'event'], ['update', 'coursework'],
    ]);
    expect(items[0]).toMatchObject({ color: '#abcdef', filled: ['time'], url: `/?view=day&date=${day(1)}&open=event:${items[0].id}:${day(1)}` });
    expect(items[2]).toMatchObject({ color: '#0a0b0c', url: `/?view=day&date=${day(2)}&open=coursework:${items[2].id}` });
    expect(items[3]).toMatchObject({ times: ['08:00'], color: '#0a0b0c', perOccurrence: true, url: `/?view=day&date=${day(1)}&open=class:${classId}:${at(1, '08:00')}` });
    expect(items[6]).toMatchObject({ id: weekly, color: '#123456', url: `/?view=day&date=${day(1)}&open=event:${weekly}:${day(1)}` });
    expect(items[8]).toMatchObject({ color: '#0a0b0c', url: `/?view=day&date=${day(3)}&open=coursework:${homework}` });
    expect(items[9].times).toEqual(['08:00']);
    expect(items[11]).toMatchObject({ date: day(4), color: '#123456', url: `/?view=day&date=${day(4)}&open=event:${oneOff}:${day(4)}` });

    expect(await undoChanges(service, undo, DEV_USER_ID)).toBeNull();
    await expectAsBefore();
  });

  it('undoing one day takes back only that day’s changes', async () => {
    const { plans, snap } = await everyKind();
    const { undo } = await execute(service, DEV_USER_ID, plans, snap);
    const days = undoByDay(undo);
    expect(days.map((d) => d.date)).toEqual([day(-1), day(1), day(2), day(3), day(4), EVERY_WEEK]);

    expect(await undoChanges(service, days.find((d) => d.date === day(1))!.undo, DEV_USER_ID)).toBeNull();
    const { events } = await rows();
    expect(events.map((e) => e.title)).toEqual(['dentist', 'finished', 'gym', 'weekly'].map((n) => `${MARK} ${n}`));
    expect((await completions()).map((r) => r.join(' ')).sort()).toEqual([`class ${day(2)} 08:00:00`, `class ${day(3)} 08:00:00`]);

    expect(await undoChanges(service, days.filter((d) => d.date !== day(1)).flatMap((d) => d.undo), DEV_USER_ID)).toBeNull();
    await expectAsBefore();
  });

  it('the signed-in app undoes it under RLS, and another user can’t', async () => {
    const { plans, snap } = await everyKind();
    const { undo } = await execute(service, DEV_USER_ID, plans, snap);

    await undoChanges(await signIn('other@penciled.local'), undo);
    await undoChanges(service, undo, OTHER_USER_ID);
    await expectWritten();

    expect(await undoChanges(await signIn('dev@penciled.local'), undo)).toBeNull();
    await expectAsBefore();
  });

  it('a meeting already done is left done by the undo', async () => {
    await fixtures();
    await service.from('occurrence_completions').insert({ user_id: DEV_USER_ID, class_id: classId, occurrence_date: day(1), occurrence_time: '08:00' });
    const { items, undo } = await execute(service, DEV_USER_ID, [classDone(1), classDone(2)], await snapshot());
    expect(items.map((i) => i.times)).toEqual([[], ['08:00']]);
    await undoChanges(service, undo, DEV_USER_ID);
    expect(await completions()).toEqual([['class', day(1), '08:00:00']]);
  });

  it('120 changes go in a handful of queries and come back out', async () => {
    await fixtures();
    const plans = [
      ...Array.from({ length: 60 }, (_, i) => classDone(i)),
      ...Array.from({ length: 60 }, (_, i) => addEvent(`${MARK} bulk ${i}`)),
    ];
    const snap = await snapshot();
    let queries = 0;
    const counting = new Proxy(service, {
      get(target, key) {
        if (key !== 'from') return Reflect.get(target, key);
        return (table: 'events') => (queries++, target.from(table));
      },
    }) as Db;
    const started = Date.now();
    const { items, undo } = await execute(counting, DEV_USER_ID, plans, snap);
    expect(Date.now() - started).toBeLessThan(5000);
    expect(queries).toBe(2);
    expect(items).toHaveLength(120);
    expect(await completions()).toHaveLength(60);
    expect((await rows()).events).toHaveLength(63);

    queries = 0;
    expect(await undoChanges(counting, undo, DEV_USER_ID)).toBeNull();
    expect(queries).toBe(2);
    expect(await completions()).toEqual([]);
    expect((await rows()).events).toHaveLength(3);
  });

  it('a write that fails takes back the others', async () => {
    const { plans, snap } = await everyKind();
    const failing = new Proxy(service, {
      get(target, key) {
        if (key !== 'from') return Reflect.get(target, key);
        return (table: 'events') => {
          const query = target.from(table);
          if (table !== 'events') return query;
          return new Proxy(query, {
            get: (q, k) => (k === 'update'
              ? (values: { starts_at?: string }) => (values.starts_at === at(4, '15:00') ? { in: () => ({ eq: async () => ({ error: { message: 'update failed' } }) }) } : q.update(values))
              : Reflect.get(q, k).bind(q)),
          });
        };
      },
    }) as Db;
    await expect(execute(failing, DEV_USER_ID, plans, snap)).rejects.toMatchObject({ message: 'update failed' });
    await expectAsBefore();
  });
});
