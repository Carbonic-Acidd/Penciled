import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { geminiEnabled, geminiJson } from '../../server/gemini';
import { HttpError } from '../../server/http';
import { loadSnapshot } from '../../server/quick-add/context';
import { readPlan } from '../../server/quick-add/parse-gemini';
import { quickAdd } from '../../server/quick-add/quick-add';
import { createServiceClient } from '../../server/supabase';
import { quickAddResultSchema, type PlanAction, type QuickAddResult } from '../../shared/quick-add';
import { EVERY_WEEK, undoByDay, undoChanges } from '../../shared/quick-add-undo';
import { utcToZoned, weekdayOf, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, OTHER_USER_ID, signIn, supabaseUp } from './helpers';

vi.mock('../../server/gemini', () => ({ geminiEnabled: vi.fn(() => true), geminiJson: vi.fn(async () => null) }));
vi.mock('../../server/push/sender', () => ({ getPushSender: () => ({ send: vi.fn(async () => ({ reachedApple: true })) }) }));

const TZ = 'America/New_York';
const SEMESTER_END = '2027-04-28';
const at = (date: string, time: string) => zonedToUtc(date, time, TZ);
const NOW = at('2027-01-12', '10:15');

type Ref = (id: string) => string;

describe.skipIf(!supabaseUp)('quick add: plans run end to end and undo exactly', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const semester = randomUUID();
  const classes = { ood: randomUUID(), diffeq: randomUUID(), physics: randomUUID(), fundies: randomUUID(), seminar: randomUUID() };
  const mine: string[] = Object.values(classes);
  let priorCompletions = new Set<string>();
  let user: Awaited<ReturnType<typeof signIn>>;

  const ok = <T>({ data, error }: { data: T; error: { message: string } | null }): T => {
    if (error) throw new Error(error.message);
    return data;
  };

  async function state() {
    const [events, coursework, completions] = await Promise.all([
      service.from('events').select('*').eq('user_id', DEV_USER_ID).order('id'),
      service.from('coursework').select('*').eq('user_id', DEV_USER_ID).order('id'),
      service.from('occurrence_completions').select('class_id, event_id, occurrence_date, occurrence_time').eq('user_id', DEV_USER_ID),
    ]);
    const bare = (rows: { updated_at: string }[]) => rows.map((row) => ({ ...row, updated_at: null }));
    return {
      events: bare(ok(events) ?? []),
      coursework: bare(ok(coursework) ?? []),
      completions: (ok(completions) ?? []).map((r) => [r.class_id ?? r.event_id, r.occurrence_date, r.occurrence_time].join(' ')).sort(),
    };
  }

  const completionsOf = async (ids: string[]) => {
    const rows = ok(await service.from('occurrence_completions').select('class_id, event_id, occurrence_date, occurrence_time').eq('user_id', DEV_USER_ID)) ?? [];
    return rows
      .filter((r) => ids.includes((r.class_id ?? r.event_id)!))
      .map((r) => ({ id: (r.class_id ?? r.event_id)!, date: r.occurrence_date, time: r.occurrence_time }))
      .sort((a, b) => `${a.date} ${a.time} ${a.id}`.localeCompare(`${b.date} ${b.time} ${b.id}`));
  };

  const event = async (title: string, date: string, time: string, more: { repeat?: string; weekdays?: number[]; location?: string; repeat_until?: string; user_id?: string } = {}) =>
    ok(await service.from('events').insert({ user_id: DEV_USER_ID, title, starts_at: at(date, time).toISOString(), ...more }).select('*').single())!;

  const work = async (classId: string, title: string, date: string, time: string, more: { kind?: string; progress?: number; source?: string } = {}) =>
    ok(await service.from('coursework').insert({ user_id: DEV_USER_ID, class_id: classId, kind: 'assignment', title, due_at: at(date, time).toISOString(), ...more }).select('*').single())!;

  const eventRow = async (id: string) => ok(await service.from('events').select('*').eq('id', id).single())!;
  const workRow = async (id: string) => ok(await service.from('coursework').select('*').eq('id', id).single())!;

  async function plan(build: (ref: Ref) => PlanAction[], now = NOW) {
    const snap = await loadSnapshot(service, DEV_USER_ID, now);
    const refs = new Map([...snap.allClasses, ...snap.events, ...snap.coursework].map((x) => [x.id, x.ref]));
    const ref: Ref = (id) => {
      const found = refs.get(id);
      if (!found) throw new Error(`no ref for ${id}`);
      return found;
    };
    vi.mocked(geminiJson).mockResolvedValue({ reading: 'What the student asked.', assumptions: [], actions: build(ref) });
    return snap;
  }

  async function say(text: string, build: (ref: Ref) => PlanAction[], now = NOW) {
    await plan(build, now);
    return quickAdd(service, DEV_USER_ID, text, { push: false, now });
  }

  async function undoRestores(result: QuickAddResult, before: Awaited<ReturnType<typeof state>>) {
    expect(await undoChanges(user, result.undo)).toBeNull();
    expect(await state()).toEqual(before);
  }

  async function removeFixtures() {
    const rows = ok(await service.from('occurrence_completions').select('id').eq('user_id', DEV_USER_ID)) ?? [];
    const added = rows.map((r) => r.id).filter((id) => !priorCompletions.has(id));
    if (added.length) ok(await service.from('occurrence_completions').delete().in('id', added));
    ok(await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', 'ZQ%'));
    ok(await service.from('events').delete().eq('user_id', OTHER_USER_ID).like('title', 'ZQ%'));
    ok(await service.from('coursework').delete().eq('user_id', DEV_USER_ID).like('title', 'ZQ%'));
  }

  beforeAll(async () => {
    user = await signIn('dev@penciled.local');
    priorCompletions = new Set((ok(await service.from('occurrence_completions').select('id').eq('user_id', DEV_USER_ID)) ?? []).map((r) => r.id));
    ok(await service.from('semesters').insert({ id: semester, user_id: DEV_USER_ID, name: 'ZQ semester', start_date: '2026-08-01', end_date: SEMESTER_END }));
    const seeded = [
      [classes.ood, 'ZQ 3500 Object Design', [2, 5], '13:35', '15:15'],
      [classes.diffeq, 'ZQ 2341 Differential Equations', [1, 3, 4], '11:45', '12:50'],
      [classes.physics, 'ZQ 1151 Physics', [1, 3, 4], '09:15', '10:20'],
      [classes.fundies, 'ZQ 2510 Fundies', [2, 5], '15:25', '17:05'],
      [classes.seminar, 'ZQ 4100 Seminar', [1, 3], '14:00', '15:00'],
    ] as const;
    ok(await service.from('classes').insert(seeded.map(([id, name]) => ({ id, user_id: DEV_USER_ID, semester_id: semester, name, start_date: '2027-01-06', end_date: SEMESTER_END }))));
    ok(await service.from('class_patterns').insert(seeded.map(([class_id, , weekdays, start_time, end_time]) => ({ user_id: DEV_USER_ID, class_id, weekdays: [...weekdays], start_time, end_time }))));
  });
  beforeEach(() => {
    vi.mocked(geminiEnabled).mockReturnValue(true);
    vi.mocked(geminiJson).mockReset();
  });
  afterEach(removeFixtures);
  afterAll(async () => {
    await removeFixtures();
    ok(await service.from('semesters').delete().eq('id', semester));
  });

  it('cancels every meeting of one class for the week of the 17th', async () => {
    const before = await state();
    const text = 'cancle all my diff eq clases for the week of the 17th';
    const result = await say(text, (ref) => [{ op: 'mark_done', said: text, target: { type: 'class', ids: [ref(classes.diffeq)], from: '2027-01-17', to: '2027-01-23', all: true } }]);
    expect(await completionsOf(mine)).toEqual(['2027-01-18', '2027-01-20', '2027-01-21'].map((date) => ({ id: classes.diffeq, date, time: '11:45:00' })));
    expect(result.summary).toBe('Done: ZQ\u00a02341 Jan\u00a018,\u00a020,\u00a021');
    expect(result.details).toHaveLength(1);
    expect(result.details[0]).toBe('ZQ\u00a02341: Jan 18, 20, 21');
    await undoRestores(result, before);
  });

  it('a snow day marks only the classes that meet that day', async () => {
    const before = await state();
    const snap = await loadSnapshot(service, DEV_USER_ID, NOW);
    const text = 'snow day tmrw no school 🙏';
    const result = await say(text, () => [
      { op: 'mark_done', said: 'snow day tmrw no school', target: { type: 'class', ids: snap.classes.map((c) => c.ref), from: '2027-01-13', to: '2027-01-13', all: true } },
    ]);
    expect((await completionsOf(mine)).map((r) => [r.id, r.date, r.time])).toEqual([
      [classes.physics, '2027-01-13', '09:15:00'],
      [classes.diffeq, '2027-01-13', '11:45:00'],
      [classes.seminar, '2027-01-13', '14:00:00'],
    ]);
    const meetsWednesday = snap.classes.filter((c) => c.patterns.some((p) => (p.kind ?? 'meeting') === 'meeting' && p.weekdays.includes(3))).map((c) => c.id);
    const marked = result.items.map((i) => i.id);
    expect(marked.filter((id) => !meetsWednesday.includes(id))).toEqual([]);
    expect(marked.filter((id) => mine.includes(id)).sort()).toEqual([classes.diffeq, classes.physics, classes.seminar].sort());
    expect(result.summary).toMatch(/^Done: ZQ\u00a01151, .*Wed( \+\d+ more)?$/);
    expect(result.details.length).toBeGreaterThan(0);
    expect(result.details.length).toBeLessThanOrEqual(3);
    await undoRestores(result, before);
  });

  it('cancels a dictation-garbled class by ref', async () => {
    const before = await state();
    const text = 'cancel death eek on wednesday';
    const result = await say(text, (ref) => [{ op: 'mark_done', said: text, target: { type: 'class', ids: [ref(classes.diffeq)], words: 'death eek', from: '2027-01-13', to: '2027-01-13' } }]);
    expect(await completionsOf(mine)).toEqual([{ id: classes.diffeq, date: '2027-01-13', time: '11:45:00' }]);
    expect(result.summary).toMatch(/^Marked done: ZQ.*Wed$/);
    expect(result.details).toEqual([]);
    await undoRestores(result, before);
  });

  it('moving and changing one event in one sentence says both, on its new day', async () => {
    const dentist = await event('ZQ Dentist', '2027-01-12', '15:00');
    const before = await state();
    const text = 'push my dentist thing to thursday, make it 90 min, and add zq gym friday 7am';
    const result = await say(text, (ref) => [
      { op: 'move', said: text, target: { type: 'event', ids: [ref(dentist.id)] }, toDate: '2027-01-14' },
      { op: 'update', said: text, target: { type: 'event', ids: [ref(dentist.id)] }, durationMinutes: 90 },
      { op: 'add_event', said: text, title: 'ZQ Gym', date: '2027-01-15', time: '07:00' },
    ]);
    expect(result.summary).toMatch(/^Moved ZQ Dentist to Thu 3pm · ZQ Dentist: 90 min · Added ZQ Gym Fri 7–8am$/);
    expect(result.items[0].date).toBe('2027-01-14');
    expect(undoByDay(result.undo).map((d) => d.date)).toEqual(['2027-01-14', '2027-01-15']);
    await undoRestores(result, before);
  });

  it('moves a one-off event to another day at the same time', async () => {
    const dentist = await event('ZQ Dentist', '2027-01-12', '15:00');
    const before = await state();
    const text = 'push my dentist thing to thursday same time';
    const result = await say(text, (ref) => [{ op: 'move', said: text, target: { type: 'event', ids: [ref(dentist.id)] }, toDate: '2027-01-14' }]);
    expect(Date.parse((await eventRow(dentist.id)).starts_at)).toBe(at('2027-01-14', '15:00').getTime());
    expect(result.summary).toBe('Moved ZQ Dentist to Thu 3pm');
    expect(result.details).toEqual([]);
    await undoRestores(result, before);
  });

  it('a move and a new place for one week of a weekly event leave the series alone', async () => {
    const soccer = await event('ZQ Club soccer', '2027-01-07', '21:00', { repeat: 'weekly', weekdays: [4], location: 'Carter Field' });
    const before = await state();
    const text = 'move club soccer thursday to 8pm in curry';
    const target = (ref: Ref) => ({ type: 'event' as const, ids: [ref(soccer.id)], from: '2027-01-14', to: '2027-01-14' });
    const result = await say(text, (ref) => [
      { op: 'move', said: 'move club soccer thursday to 8pm', target: target(ref), toTime: '20:00' },
      { op: 'update', said: 'in curry', target: target(ref), location: 'Curry' },
    ]);
    expect(await eventRow(soccer.id)).toEqual(soccer);
    expect(await eventRow(result.items[0].id)).toMatchObject({ location: 'Curry', repeat: 'once' });
    expect(result.items).toHaveLength(1);
    await undoRestores(result, before);
  });

  it('marks three homeworks done with a short headline and details', async () => {
    const homework: Awaited<ReturnType<typeof work>>[] = [];
    for (const n of [4, 5, 6]) homework.push(await work(classes.fundies, `ZQ HW ${n}`, `2027-01-${11 + n}`, '23:59'));
    const before = await state();
    const result = await say('fundies hw 4 5 and 6 are done thank god', (ref) =>
      homework.map((h, i) => ({ op: 'mark_done' as const, said: `fundies hw ${i + 4} are done`, target: { type: 'coursework' as const, ids: [ref(h.id)] } })));
    for (const h of homework) {
      const row = await workRow(h.id);
      expect(row.is_completed).toBe(true);
      expect(Date.parse(row.completed_at!)).toBe(NOW.getTime());
    }
    expect(result.summary).toBe('Done: ZQ HW 4 Fri · ZQ HW 5 Sat · ZQ HW 6 Sun');
    expect(result.details).toEqual(['Done: ZQ HW 4, ZQ HW 5, ZQ HW 6']);
    await undoRestores(result, before);
  });

  it('adds a weekly event until the semester ends, and Undo deletes it', async () => {
    const before = await state();
    const snap = await loadSnapshot(service, DEV_USER_ID, NOW);
    expect(snap.semester?.end_date).toBe(SEMESTER_END);
    const text = 'gym mwf 7am till the semester ends';
    const result = await say(text, () => [{ op: 'add_event', said: text, title: 'ZQ Gym', date: '2027-01-13', time: '07:00', repeatWeekdays: [1, 3, 5], repeatUntil: snap.semester!.end_date }]);
    const row = await eventRow(result.items[0].id);
    expect(row).toMatchObject({ title: 'ZQ Gym', repeat: 'weekly', weekdays: [1, 3, 5], repeat_until: SEMESTER_END, source: 'quick_add' });
    expect(Date.parse(row.starts_at)).toBe(at('2027-01-13', '07:00').getTime());
    expect(result.summary).toBe('ZQ Gym Mon, Wed, Fri 7–8am until Apr 28');
    expect(result.details).toEqual([]);
    await undoRestores(result, before);
  });

  it('pushes a Canvas exam back a week onto a class meeting, and Undo restores it', async () => {
    const midterm = await work(classes.physics, 'ZQ Midterm 1', '2027-02-04', '09:15', { kind: 'exam', source: 'canvas' });
    const before = await state();
    const text = 'physics midterm got pushed back a week';
    const result = await say(text, (ref) => [{ op: 'move', said: text, target: { type: 'coursework', ids: [ref(midterm.id)] }, shiftDays: 7 }]);
    const row = await workRow(midterm.id);
    expect(Date.parse(row.due_at)).toBe(at('2027-02-11', '09:15').getTime());
    expect(row.is_edited).toBe(true);
    expect(row.duration_minutes).toBe(65);
    expect(result.summary).toMatch(/^Moved ZQ Midterm 1 \(.+\) to Feb 11 9:15–10:20am$/);
    await undoRestores(result, before);
    expect(await workRow(midterm.id)).toMatchObject({ is_edited: false, duration_minutes: null });
  });

  it('finishes a report and skips one week of a weekly event in one go', async () => {
    const report = await work(classes.physics, 'ZQ lab report', '2027-01-15', '23:59');
    const soccer = await event('ZQ club soccer', '2027-01-07', '21:00', { repeat: 'weekly', weekdays: [2, 4], repeat_until: '2027-04-30' });
    const before = await state();
    const result = await say('finished the lab report, also skipping club soccer tonight its pouring', (ref) => [
      { op: 'mark_done', said: 'finished the lab report', target: { type: 'coursework', ids: [ref(report.id)] } },
      { op: 'mark_done', said: 'skipping club soccer tonight', target: { type: 'event', ids: [ref(soccer.id)], from: '2027-01-12', to: '2027-01-12' } },
    ]);
    expect((await workRow(report.id)).is_completed).toBe(true);
    expect((await eventRow(soccer.id)).is_completed).toBe(false);
    expect(await completionsOf([soccer.id])).toEqual([{ id: soccer.id, date: '2027-01-12', time: null }]);
    expect(result.items.map((i) => [i.action, i.type, i.perOccurrence])).toEqual([['done', 'coursework', false], ['done', 'event', true]]);
    expect(result.summary).toMatch(/^Done: ZQ lab report .* · ZQ club soccer today$/);
    expect(result.details).toEqual([]);
    await undoRestores(result, before);
  });

  it('deletes coursework, an event and a weekly event for good, and Undo brings back every row that went with them', async () => {
    const essay = await work(classes.ood, 'ZQ Essay', '2027-01-15', '23:59', { source: 'syllabus' });
    const dentist = await event('ZQ Dentist', '2027-01-14', '15:00');
    const gym = await event('ZQ Gym', '2027-01-05', '07:00', { repeat: 'weekly', weekdays: [2, 4] });
    ok(await service.from('occurrence_completions').insert({ user_id: DEV_USER_ID, event_id: gym.id, occurrence_date: '2027-01-07' }));
    const reviews = async () => ok(await service.from('review_items').select('*').eq('user_id', DEV_USER_ID).eq('coursework_id', essay.id));
    ok(await service.from('review_items').insert({ user_id: DEV_USER_ID, source: 'syllabus', kind: 'coursework_change', class_id: classes.ood, coursework_id: essay.id, payload: { title: 'ZQ Essay 1' } }));
    const [before, waiting] = [await state(), await reviews()];
    expect(waiting).toHaveLength(1);

    const result = await say('delete the zq essay, the zq dentist and zq gym', (ref) => [
      { op: 'delete', said: 'delete the zq essay', target: { type: 'coursework', ids: [ref(essay.id)] } },
      { op: 'delete', said: 'the zq dentist', target: { type: 'event', ids: [ref(dentist.id)] } },
      { op: 'delete', said: 'zq gym', target: { type: 'event', ids: [ref(gym.id)] } },
    ]);
    const after = await state();
    const isGone = (row: object) => 'id' in row && [essay.id, dentist.id, gym.id].some((id) => id === row.id);
    expect(after.events).toEqual(before.events.filter((r) => !isGone(r)));
    expect(after.coursework).toEqual(before.coursework.filter((r) => !isGone(r)));
    expect(before.events.length + before.coursework.length - after.events.length - after.coursework.length).toBe(3);
    expect(await reviews()).toEqual([]);
    expect(result.items.map((i) => [i.action, i.id, i.url])).toEqual([
      ['delete', essay.id, '/?view=day&date=2027-01-15'], ['delete', dentist.id, '/?view=day&date=2027-01-14'], ['delete', gym.id, '/?view=day&date=2027-01-12'],
    ]);
    expect(result.summary).toBe('Deleted: ZQ Essay Fri · ZQ Dentist Thu · ZQ Gym every week');
    expect(undoByDay(result.undo).map((d) => d.date)).toEqual(['2027-01-14', '2027-01-15', EVERY_WEEK]);

    const { undo } = quickAddResultSchema.parse(JSON.parse(JSON.stringify(result)));
    expect(await undoChanges(await signIn('other@penciled.local'), undo)).not.toBeNull();
    expect(await state()).toEqual(after);
    await undoRestores({ ...result, undo }, before);
    expect(await reviews()).toEqual(waiting);
  });

  it('puts a canceled class back on, and Undo cancels it again', async () => {
    ok(await service.from('occurrence_completions').insert({ user_id: DEV_USER_ID, class_id: classes.physics, occurrence_date: '2027-01-13', occurrence_time: '09:15' }));
    const before = await state();
    const text = 'wait actually i DO have physics tmrw';
    const result = await say(text, (ref) => [{ op: 'undo_done', said: 'i DO have physics tmrw', target: { type: 'class', ids: [ref(classes.physics)], from: '2027-01-13', to: '2027-01-13' } }]);
    expect(await completionsOf(mine)).toEqual([]);
    expect(result.items.map((i) => [i.action, i.date, i.times])).toEqual([['undone', '2027-01-13', ['09:15']]]);
    expect(result.summary).toMatch(/^Back on: ZQ.*Wed$/);
    await undoRestores(result, before);
    expect(await completionsOf(mine)).toEqual([{ id: classes.physics, date: '2027-01-13', time: '09:15:00' }]);
  });

  it('sets a project’s progress, and Undo restores the old value', async () => {
    const capstone = await work(classes.ood, 'ZQ Capstone project', '2027-04-20', '23:59', { kind: 'project', progress: 20 });
    const before = await state();
    const text = 'im like halfway thru the capstone lol';
    const result = await say(text, (ref) => [{ op: 'update', said: 'halfway thru the capstone', target: { type: 'coursework', ids: [ref(capstone.id)] }, progress: 50 }]);
    expect((await workRow(capstone.id)).progress).toBe(50);
    expect(result.summary).toBe('ZQ Capstone project: 50%');
    await undoRestores(result, before);
    expect((await workRow(capstone.id)).progress).toBe(20);
  });

  it('adds notes and a color to an event and notes to coursework, and Undo puts both back', async () => {
    const dentist = await event('ZQ Dentist', '2027-01-20', '15:00');
    const essay = await work(classes.ood, 'ZQ Essay', '2027-01-22', '23:59');
    await service.from('events').update({ notes: 'Room 210' }).eq('id', dentist.id);
    const before = await state();
    const text = 'make the dentist blue, add notes to it: bring my card, the forms and a book, and note on the essay that it is 4 pages';
    const result = await say(text, (ref) => [
      { op: 'update', said: 'make the dentist blue', target: { type: 'event', ids: [ref(dentist.id)] }, color: 'Blue' },
      { op: 'update', said: 'bring my card, the forms', target: { type: 'event', ids: [ref(dentist.id)] }, notes: ['My card', 'The forms'] },
      { op: 'update', said: 'and a book', target: { type: 'event', ids: [ref(dentist.id)] }, notes: ['A book'] },
      { op: 'update', said: 'note on the essay that it is 4 pages', target: { type: 'coursework', ids: [ref(essay.id)] }, notes: ['It is 4 pages'] },
    ]);
    expect(await eventRow(dentist.id)).toMatchObject({ color: '#2563eb', notes: 'Room 210\n• My card\n• The forms\n• A book' });
    expect(await workRow(essay.id)).toMatchObject({ details: 'It is 4 pages' });
    expect(quickAddResultSchema.parse(result).undo).toEqual(result.undo);
    await undoRestores(result, before);
  });

  it('adds an event with its notes and saved color on the Monday coming up', async () => {
    const color = ok(await service.from('saved_colors').insert({ user_id: DEV_USER_ID, name: 'ZQ Party!', hex: '#9333ea' }).select('id').single())!;
    try {
      const text = 'zq party for monday, bring cake and candles';
      const now = at('2027-01-16', '14:00');
      const result = await say(text, () => [{ op: 'add_event', said: text, title: 'ZQ party', date: '2027-01-11', time: '19:00', notes: ['Bring cake', 'Bring candles'] }], now);
      const row = await eventRow(result.id);
      expect(row).toMatchObject({ color: '#9333ea', notes: '• Bring cake\n• Bring candles' });
      expect(utcToZoned(new Date(row.starts_at), TZ)).toMatchObject({ date: '2027-01-18', time: '19:00' });
    } finally {
      await service.from('saved_colors').delete().eq('id', color.id);
    }
  });

  it('never touches another user’s row named by id', async () => {
    const theirs = await event('ZQ private thing', '2027-01-13', '12:00', { user_id: OTHER_USER_ID });
    const before = await state();
    const text = 'push ZQ private thing back a day';
    const move: PlanAction = { op: 'move', said: text, target: { type: 'event', ids: [theirs.id] }, shiftDays: 1 };
    await expect(say(text, () => [move])).rejects.toBeInstanceOf(HttpError);
    await expect(say(text, () => [{ op: 'mark_done', said: text, target: { type: 'event', ids: [theirs.id] } }])).rejects.toBeInstanceOf(HttpError);
    await expect(say('delete ZQ private thing', () => [{ op: 'delete', said: 'delete ZQ private thing', target: { type: 'event', ids: [theirs.id] } }])).rejects.toBeInstanceOf(HttpError);
    expect(await state()).toEqual(before);
    expect(await eventRow(theirs.id)).toEqual(theirs);

    const own = await event('ZQ private thing', '2027-01-13', '12:00');
    const withOwn = await state();
    const result = await say(text, () => [move]);
    expect(result.items.map((i) => i.id)).toEqual([own.id]);
    expect(await eventRow(theirs.id)).toEqual(theirs);
    await undoRestores(result, withOwn);
  });

  it('cancels across the daylight-saving change at the class’s local time', async () => {
    const before = await state();
    const now = at('2027-03-08', '08:00');
    const text = 'cancel seminar this week and next';
    const result = await say(text, (ref) => [{ op: 'mark_done', said: text, target: { type: 'class', ids: [ref(classes.seminar)], from: '2027-03-08', to: '2027-03-19', all: true } }], now);
    const dates = ['2027-03-08', '2027-03-10', '2027-03-15', '2027-03-17'];
    expect(await completionsOf(mine)).toEqual(dates.map((date) => ({ id: classes.seminar, date, time: '14:00:00' })));
    const starts = result.items.map((i) => new URL(i.url, 'http://x').searchParams.get('open')!.slice(`class:${i.id}:`.length));
    expect(starts).toEqual(['2027-03-08T19:00:00.000Z', '2027-03-10T19:00:00.000Z', '2027-03-15T18:00:00.000Z', '2027-03-17T18:00:00.000Z']);
    expect(starts.map((s) => utcToZoned(new Date(s), TZ).time)).toEqual(['14:00', '14:00', '14:00', '14:00']);
    expect(dates.map(weekdayOf)).toEqual([1, 3, 1, 3]);
    await undoRestores(result, before);
  });

  const many = (count: number) => () => Array.from({ length: count }, (_, n): PlanAction => ({
    op: 'add_event', said: 'fill my thursday with a hundred blocks', title: `ZQ block ${n + 1}`, date: '2027-01-14', time: `${String(n % 24).padStart(2, '0')}:00`,
  }));

  it('adds a hundred events with one short summary, and Undo removes them all', async () => {
    const before = await state();
    const result = await say('fill my thursday with a hundred blocks', many(100));
    const { count } = await service.from('events').select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID).like('title', 'ZQ block %');
    expect(count).toBe(100);
    expect(result.summary).toMatch(/^Added ZQ block 1, ZQ block 2, .* Thu \+95 more$/);
    expect(result.summary.length).toBeLessThanOrEqual(80);
    expect(result.details.length).toBeLessThanOrEqual(3);
    await undoRestores(result, before);
  });

  it('rejects a plan of 101 actions and writes nothing', async () => {
    const before = await state();
    const text = 'zq pile of blocks';
    const snap = await plan(many(101));
    expect(await readPlan(text, snap)).toBeNull();
    await expect(quickAdd(service, DEV_USER_ID, text, { push: false, now: NOW })).rejects.toBeInstanceOf(HttpError);
    expect(await state()).toEqual(before);
  });
});
