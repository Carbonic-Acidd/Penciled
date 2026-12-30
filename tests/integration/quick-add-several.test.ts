import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { geminiEnabled, geminiJson } from '../../server/gemini';
import { HttpError } from '../../server/http';
import { loadSnapshot } from '../../server/quick-add/context';
import { quickAdd } from '../../server/quick-add/quick-add';
import { createServiceClient, type Db } from '../../server/supabase';
import { quickAddResultSchema } from '../../shared/quick-add';
import { undoChanges } from '../../shared/quick-add-undo';
import { addDays, todayIn, weekdayOf } from '../../shared/time';
import { DEV_USER_ID, SEMESTER_ID, signIn, supabaseUp } from './helpers';

vi.mock('../../server/gemini', () => ({ geminiEnabled: vi.fn(() => false), geminiJson: vi.fn(async () => null) }));
const send = vi.hoisted(() => vi.fn(async () => ({ reachedApple: true })));
vi.mock('../../server/push/sender', () => ({ getPushSender: () => ({ send }) }));

const TZ = 'America/New_York';
const TITLE = 'Zylophone recital';

describe.skipIf(!supabaseUp)('quick add: several things in one sentence', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const today = todayIn(TZ);
  const sunday = addDays(today, 14 - weekdayOf(today));
  const ordinal = (date: string) => {
    const day = Number(date.slice(8));
    const suffix = [11, 12, 13].includes(day) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[day % 10] ?? 'th';
    return `${new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long' })} ${day}${suffix}`;
  };
  const weekday = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'long', month: 'long', day: 'numeric' });
  let deq = '';

  const completions = async () =>
    (await service.from('occurrence_completions').select('occurrence_date, occurrence_time').eq('class_id', deq).order('occurrence_date')).data ?? [];
  const recitals = async () => (await service.from('events').select('id').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`)).data ?? [];

  beforeAll(async () => {
    const { data, error } = await service.from('classes')
      .insert({ user_id: DEV_USER_ID, semester_id: SEMESTER_ID, name: 'ZYLO 9341 Differential Equations', start_date: addDays(today, -60), end_date: addDays(today, 60) })
      .select('id').single();
    if (error) throw error;
    deq = data.id;
    const { error: patternError } = await service.from('class_patterns').insert({ user_id: DEV_USER_ID, class_id: deq, weekdays: [1, 3, 4], start_time: '08:00', end_time: '09:05' });
    if (patternError) throw patternError;
  });
  beforeEach(() => {
    vi.mocked(geminiEnabled).mockReturnValue(false);
    vi.mocked(geminiJson).mockResolvedValue(null);
    send.mockClear();
  });
  afterEach(async () => {
    await service.from('occurrence_completions').delete().eq('class_id', deq);
    await service.from('events').delete().eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
  });
  afterAll(async () => {
    if (deq) await service.from('classes').delete().eq('id', deq);
  });

  it('"cancle all my diff eq clases for the week of the …": every meeting that week, and one Undo takes them all back', async () => {
    const wednesday = addDays(sunday, 3);
    const result = await quickAdd(service, DEV_USER_ID, `cancle all my diff eq clases for the week of the ${ordinal(wednesday).split(' ')[1]}`, { push: false });
    const meetings = [addDays(sunday, 1), addDays(sunday, 3), addDays(sunday, 4)];
    expect(await completions()).toEqual(meetings.map((d) => ({ occurrence_date: d, occurrence_time: '08:00:00' })));
    expect(result.items.map((i) => [i.action, i.type, i.id, i.date, i.times])).toEqual(meetings.map((d) => ['done', 'class', deq, d, ['08:00']]));
    expect(result.summary).toMatch(/^Done: ZYLO.9341 .*\d$/);
    expect(result.details).toEqual([expect.stringMatching(/^ZYLO.9341: /)]);

    const user = await signIn('dev@penciled.local');
    expect(await undoChanges(user, result.undo)).toBeNull();
    expect(await completions()).toEqual([]);
  });

  it('"… every mon, wed and fri at 7am until …" without Gemini: one weekly event, and Undo removes the whole series', async () => {
    const until = addDays(today, 60);
    const result = await quickAdd(service, DEV_USER_ID, `${TITLE} every mon, wed and fri at 7am until ${ordinal(until)}`, { push: false });
    const { data: rows } = await service.from('events').select('title, repeat, weekdays, repeat_until, duration_minutes').eq('user_id', DEV_USER_ID).like('title', `${TITLE}%`);
    expect(rows).toEqual([{ title: TITLE, repeat: 'weekly', weekdays: [1, 3, 5], repeat_until: until, duration_minutes: 60 }]);
    expect(result.items).toMatchObject([{ action: 'add', type: 'event', repeat: { weekdays: [1, 3, 5], until } }]);
    expect(quickAddResultSchema.parse(result).items[0].repeat).toEqual({ weekdays: [1, 3, 5], until });
    const user = await signIn('dev@penciled.local');
    expect(await undoChanges(user, result.undo)).toBeNull();
    expect(await recitals()).toEqual([]);
  });

  it('adds nothing for a repeat it cannot keep', async () => {
    await expect(quickAdd(service, DEV_USER_ID, `${TITLE} every other tuesday 4pm`, { push: false })).rejects.toThrow('Penciled can only repeat things every week, so nothing was added.');
    expect(await recitals()).toEqual([]);
  });

  it('"cancel diff eq <day> and add a recital <day> at 3pm": both, with one summary', async () => {
    const monday = addDays(sunday, 1);
    const tuesday = addDays(sunday, 2);
    const result = await quickAdd(service, DEV_USER_ID, `cancel diff eq ${weekday(monday)} and add ${TITLE} ${weekday(tuesday)} at 3pm`, { push: false });
    expect(result.items.map((i) => i.action)).toEqual(['done', 'add']);
    expect(await completions()).toEqual([{ occurrence_date: monday, occurrence_time: '08:00:00' }]);
    expect(await recitals()).toHaveLength(1);
    expect(result.summary).toMatch(/^Done: ZYLO.9341 .* · Added Zylophone recital /);

    expect(await undoChanges(await signIn('dev@penciled.local'), result.undo)).toBeNull();
    expect(await completions()).toEqual([]);
    expect(await recitals()).toEqual([]);
  });

  it('an old cached app gets a done item up top when an add comes first, so it never shows “Added Added …”', async () => {
    const monday = addDays(sunday, 1);
    const tuesday = addDays(sunday, 2);
    const result = await quickAdd(service, DEV_USER_ID, `add ${TITLE} ${weekday(tuesday)} at 3pm and cancel diff eq ${weekday(monday)}`, { push: false });
    expect(result.items.map((i) => i.action)).toEqual(['add', 'done']);
    expect(result).toMatchObject({ action: 'done', id: deq, date: monday });
    expect(await undoChanges(await signIn('dev@penciled.local'), result.undo)).toBeNull();
  });

  it('two edits of the same item become one change', async () => {
    const monday = addDays(sunday, 1);
    const added = await quickAdd(service, DEV_USER_ID, `add ${TITLE} ${weekday(monday)} at 3pm`, { push: false });
    vi.mocked(geminiEnabled).mockReturnValue(true);
    const ref = (await loadSnapshot(service, DEV_USER_ID, new Date())).events.find((e) => e.id === added.id)!.ref;
    vi.mocked(geminiJson).mockResolvedValue({
      reading: 'Rename the recital and put it in Snell.',
      assumptions: [],
      actions: [
        { op: 'update', said: 'call the recital the zylophone recital finale', target: { type: 'event', ids: [ref] }, title: `${TITLE} finale` },
        { op: 'update', said: 'its at snell', target: { type: 'event', ids: [ref] }, location: 'Snell Library' },
      ],
    });
    const result = await quickAdd(service, DEV_USER_ID, 'call the recital the zylophone recital finale, its at snell', { push: false });
    expect(result.items).toHaveLength(1);
    const { data } = await service.from('events').select('title, location').eq('id', added.id).single();
    expect(data).toEqual({ title: `${TITLE} finale`, location: 'Snell Library' });
    expect(await undoChanges(await signIn('dev@penciled.local'), result.undo)).toBeNull();
    const { data: back } = await service.from('events').select('title, location').eq('id', added.id).single();
    expect(back).toEqual({ title: TITLE, location: null });
  });

  it('one part it can’t do refuses the whole sentence, naming that part, and writes nothing', async () => {
    const monday = addDays(sunday, 1);
    const err = await quickAdd(service, DEV_USER_ID, `cancel diff eq ${weekday(monday)} and finished my zylophonics essay 99`, { push: false }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).message).toMatch(/^“finished my zylophonics essay 99”: /);
    expect(await completions()).toEqual([]);
  });

  it('a dozen things at once: one short summary and push, and one Undo', async () => {
    const monday = weekday(addDays(sunday, 1));
    const sentence = Array.from({ length: 12 }, (_, n) => `add ${TITLE} ${n + 1} ${monday} at ${n + 1}pm`).join('; ').replace('12pm', '11am');
    const result = await quickAdd(service, DEV_USER_ID, sentence);
    expect(await recitals()).toHaveLength(12);
    expect(result.summary).toMatch(/^Added Zylophone recital 1, Zylophone recital 2 .* \+10 more$/);
    expect(result.details).toHaveLength(3);
    expect(result.skipped).toEqual([]);
    expect(result.details[2]).toBe('+10 more');
    expect(send).toHaveBeenCalledWith(DEV_USER_ID, { title: 'Added 12 events', body: result.details.join('\n'), url: `/?view=day&date=${result.date}&undo=${result.undoId}` });
    expect(await undoChanges(await signIn('dev@penciled.local'), result.undo)).toBeNull();
    expect(await recitals()).toEqual([]);
  });

  it('more than a hundred things is refused whole, and nothing is added', async () => {
    const monday = weekday(addDays(sunday, 1));
    const sentence = Array.from({ length: 101 }, (_, n) => `add ${TITLE} ${n + 1} ${monday} at 3pm`).join('; ');
    const err = await quickAdd(service, DEV_USER_ID, sentence, { push: false }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).message).toMatch(/more than 100 things/);
    expect(await recitals()).toEqual([]);
  });

  it('a part that was already done is noted, and the rest still happens', async () => {
    const monday = addDays(sunday, 1);
    await quickAdd(service, DEV_USER_ID, `cancel diff eq ${weekday(monday)}`, { push: false });
    const result = await quickAdd(service, DEV_USER_ID, `cancel diff eq ${weekday(monday)} and add ${TITLE} ${weekday(monday)} at 3pm`, { push: false });
    expect(result.items.map((i) => i.action)).toEqual(['add']);
    expect(result.details).toEqual([expect.stringMatching(/^Already done: ZYLO/)]);
    expect(result.skipped).toEqual(result.details);
  });

  it('a write that fails takes back what the sentence already wrote', async () => {
    const failing = new Proxy(service, {
      get(target, key) {
        if (key !== 'from') return Reflect.get(target, key);
        return (table: string) => {
          const query = target.from(table as 'events');
          if (table !== 'events') return query;
          return Object.assign(Object.create(Object.getPrototypeOf(query)), query, {
            insert: async () => ({ data: null, error: { message: 'insert failed' } }),
          });
        };
      },
    }) as Db;
    const monday = addDays(sunday, 1);
    await expect(quickAdd(failing, DEV_USER_ID, `cancel diff eq ${weekday(monday)} and add ${TITLE} ${weekday(monday)} at 3pm`, { push: false })).rejects.toMatchObject({ message: 'insert failed' });
    expect(await completions()).toEqual([]);
    expect(await recitals()).toEqual([]);
  });

  const refOf = async () => (await loadSnapshot(service, DEV_USER_ID, new Date())).classes.find((c) => c.id === deq)!.ref;

  it('a Gemini plan: each action checked by the server, a class id it wasn’t offered dropped', async () => {
    vi.mocked(geminiEnabled).mockReturnValue(true);
    const next = addDays(today, 7 - weekdayOf(today));
    const monday = addDays(next, 1);
    vi.mocked(geminiJson).mockResolvedValue({
      reading: 'Cancel next week and add a recital.',
      assumptions: ['Next week starts Sunday'],
      actions: [
        { op: 'mark_done', said: 'can sell all my diff eq clases nxt wk', target: { type: 'class', ids: [await refOf()], from: next, to: addDays(next, 6), all: true } },
        { op: 'add_event', said: 'add a zylophone recital monday 3pm', title: TITLE, classId: 'not-a-class-of-yours', date: monday, time: '15:00', durationMinutes: 90, location: 'Snell Library' },
      ],
    });
    const result = await quickAdd(service, DEV_USER_ID, 'can sell all my diff eq clases nxt wk and add a zylophone recital monday 3pm for 90 min at snell library', { push: false });
    expect(result.items.map((i) => [i.action, i.date])).toEqual([['done', addDays(next, 1)], ['done', addDays(next, 3)], ['done', addDays(next, 4)], ['add', monday]]);
    expect(result.assumptions).toEqual(['Next week starts Sunday']);
    expect(result.summary).toMatch(/^Done: ZYLO.9341 .* · Added Zylophone recital.*(Mon|\w{3}\s\d+)( 3–4:30pm)?$/);
    const { data: recital } = await service.from('events').select('title, duration_minutes, location').eq('id', result.items[3].id).single();
    expect(recital).toEqual({ title: TITLE, duration_minutes: 90, location: 'Snell Library' });
  });

  it('a part Gemini can’t do is skipped and named, and the rest still happens', async () => {
    vi.mocked(geminiEnabled).mockReturnValue(true);
    const monday = addDays(sunday, 1);
    vi.mocked(geminiJson).mockResolvedValue({
      reading: 'Cancel diff eq Monday; the rest is not a calendar request.',
      assumptions: [],
      actions: [
        { op: 'mark_done', said: 'cancel diff eq monday', target: { type: 'class', ids: [await refOf()], from: monday, to: monday, all: true } },
        { op: 'unclear', said: 'order me a pizza', reason: 'not a calendar change' },
      ],
    });
    const result = await quickAdd(service, DEV_USER_ID, 'cancel diff eq monday and order me a pizza', { push: false });
    expect(result.items.map((i) => [i.action, i.date])).toEqual([['done', monday]]);
    expect(result.details).toEqual(['Skipped “order me a pizza”']);
    expect(result.skipped).toEqual(['Skipped “order me a pizza”']);
    expect(await completions()).toEqual([{ occurrence_date: monday, occurrence_time: '08:00:00' }]);
  });

  it('a move alone answers an old cached app with nothing it could delete', async () => {
    const monday = addDays(sunday, 1);
    const added = await quickAdd(service, DEV_USER_ID, `add ${TITLE} ${weekday(monday)} at 3pm`, { push: false });
    vi.mocked(geminiEnabled).mockReturnValue(true);
    const ref = (await loadSnapshot(service, DEV_USER_ID, new Date())).events.find((e) => e.id === added.id)!.ref;
    vi.mocked(geminiJson).mockResolvedValue({
      reading: 'Move the recital a day later.',
      assumptions: [],
      actions: [{ op: 'move', said: 'push my recital back a day', target: { type: 'event', ids: [ref] }, shiftDays: 1 }],
    });
    const result = await quickAdd(service, DEV_USER_ID, 'push my recital back a day', { push: false });
    expect(result).toMatchObject({ action: 'done', type: 'class', perOccurrence: true, times: [], id: added.id });
    expect(result.items.map((i) => [i.action, i.date])).toEqual([['move', addDays(monday, 1)]]);
    expect(await undoChanges(await signIn('dev@penciled.local'), result.undo)).toBeNull();
    const { data } = await service.from('events').select('starts_at').eq('id', added.id).single();
    expect(data!.starts_at.slice(0, 10)).toBe(monday);
  });
});
