import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { geminiEnabled, geminiJson } from '../../server/gemini';
import { HttpError } from '../../server/http';
import { quickAdd } from '../../server/quick-add/quick-add';
import { createServiceClient, type Db } from '../../server/supabase';
import { undoItems } from '../../shared/quick-add-undo';
import { addDays, todayIn, weekdayOf } from '../../shared/time';
import { DEV_USER_ID, signIn, supabaseUp } from './helpers';

vi.mock('../../server/gemini', () => ({ geminiEnabled: vi.fn(() => false), geminiJson: vi.fn(async () => null) }));

const TZ = 'America/New_York';
const SEMESTER = 'a0000000-0000-0000-0000-000000000001';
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
      .insert({ user_id: DEV_USER_ID, semester_id: SEMESTER, name: 'ZYLO 9341 Differential Equations', start_date: addDays(today, -60), end_date: addDays(today, 60) })
      .select('id').single();
    if (error) throw error;
    deq = data.id;
    const { error: patternError } = await service.from('class_patterns').insert({ user_id: DEV_USER_ID, class_id: deq, weekdays: [1, 3, 4], start_time: '08:00', end_time: '09:05' });
    if (patternError) throw patternError;
  });
  beforeEach(() => {
    vi.mocked(geminiEnabled).mockReturnValue(false);
    vi.mocked(geminiJson).mockResolvedValue(null);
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
    expect(result.summary).toMatch(/^Marked done: ZYLO.9341 /);

    const user = await signIn('dev@penciled.local');
    expect(await undoItems(user, result.items)).toBeNull();
    expect(await completions()).toEqual([]);
  });

  it('"cancel diff eq <day> and add a recital <day> at 3pm": both, with one summary', async () => {
    const monday = addDays(sunday, 1);
    const tuesday = addDays(sunday, 2);
    const result = await quickAdd(service, DEV_USER_ID, `cancel diff eq ${weekday(monday)} and add ${TITLE} ${weekday(tuesday)} at 3pm`, { push: false });
    expect(result.items.map((i) => i.action)).toEqual(['done', 'add']);
    expect(await completions()).toEqual([{ occurrence_date: monday, occurrence_time: '08:00:00' }]);
    expect(await recitals()).toHaveLength(1);
    expect(result.summary).toMatch(/^Marked done: ZYLO.9341 .* · Added Zylophone recital /);

    expect(await undoItems(await signIn('dev@penciled.local'), result.items)).toBeNull();
    expect(await completions()).toEqual([]);
    expect(await recitals()).toEqual([]);
  });

  it('one part it can’t do refuses the whole sentence, naming that part, and writes nothing', async () => {
    const monday = addDays(sunday, 1);
    const err = await quickAdd(service, DEV_USER_ID, `cancel diff eq ${weekday(monday)} and finished my zylophonics essay 99`, { push: false }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).message).toMatch(/^“finished my zylophonics essay 99”: /);
    expect(await completions()).toEqual([]);
  });

  it('more than five things in one sentence is refused whole, and nothing is added', async () => {
    const monday = weekday(addDays(sunday, 1));
    const sentence = [1, 2, 3, 4, 5, 6].map((n) => `add ${TITLE} ${n} ${monday} at ${n}pm`).join('; ');
    const err = await quickAdd(service, DEV_USER_ID, sentence, { push: false }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect((err as HttpError).message).toMatch(/more than 5 things/);
    expect(await recitals()).toEqual([]);
  });

  it('a write that fails takes back what the sentence already wrote', async () => {
    const failing = new Proxy(service, {
      get(target, key) {
        if (key !== 'from') return Reflect.get(target, key);
        return (table: string) => {
          const query = target.from(table as 'events');
          if (table !== 'events') return query;
          return Object.assign(Object.create(Object.getPrototypeOf(query)), query, {
            insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { message: 'insert failed' } }) }) }),
          });
        };
      },
    }) as Db;
    const monday = addDays(sunday, 1);
    await expect(quickAdd(failing, DEV_USER_ID, `cancel diff eq ${weekday(monday)} and add ${TITLE} ${weekday(monday)} at 3pm`, { push: false })).rejects.toMatchObject({ message: 'insert failed' });
    expect(await completions()).toEqual([]);
    expect(await recitals()).toEqual([]);
  });

  it('a Gemini reply with two requests: each checked by the server, a class id it wasn’t offered dropped', async () => {
    vi.mocked(geminiEnabled).mockReturnValue(true);
    const next = addDays(today, 7 - weekdayOf(today));
    const monday = addDays(next, 1);
    const saturday = addDays(next, 6);
    vi.mocked(geminiJson).mockResolvedValue({
      intent: 'done', title: 'Diff eq class', kind: 'event', classId: deq, date: next, until: saturday, every: true, time: null, durationMinutes: null, location: null,
      said: 'can sell all my diff eq clases nxt wk', color: null,
      more: [{
        intent: 'add', title: TITLE, kind: 'event', classId: 'not-a-class-of-yours', date: monday, until: null, every: false, time: '15:00', durationMinutes: 90, location: 'Snell Library',
        said: 'add a zylophone recital monday 3pm', color: null,
      }],
    });
    const result = await quickAdd(service, DEV_USER_ID, 'can sell all my diff eq clases nxt wk and add a zylophone recital monday 3pm for 90 min at snell library', { push: false });
    expect(result.items.map((i) => [i.action, i.date])).toEqual([['done', addDays(next, 1)], ['done', addDays(next, 3)], ['done', addDays(next, 4)], ['add', monday]]);
    const { data: recital } = await service.from('events').select('title, duration_minutes, location').eq('id', result.items[3].id).single();
    expect(recital).toEqual({ title: TITLE, duration_minutes: 90, location: 'Snell Library' });
  });
});
