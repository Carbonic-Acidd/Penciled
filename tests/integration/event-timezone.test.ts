import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { loadSnapshot } from '../../server/quick-add/context';
import { execute } from '../../server/quick-add/execute';
import { weeklyIn } from '../../shared/recurrence';
import { undoByDay, undoChanges } from '../../shared/quick-add-undo';
import type { Database } from '../../shared/database.types';
import { DEV_USER_ID, signIn, supabaseUp } from './helpers';

const NY = 'America/New_York';
const LONDON = 'Europe/London';
const TITLE = 'Timezone late show';

describe.skipIf(!supabaseUp)('an event’s timezone', () => {
  let user: SupabaseClient<Database>;
  const add = async (more: object = {}) =>
    (await user.from('events').insert({ title: TITLE, starts_at: '2027-01-13T03:00:00Z', repeat: 'weekly', weekdays: [2], ...more }).select('*').single().throwOnError()).data;
  const mark = (event_id: string, ...dates: string[]) => user.from('occurrence_completions').insert(dates.map((occurrence_date) => ({ event_id, occurrence_date }))).throwOnError();
  const marks = async (id: string) => (await user.from('occurrence_completions').select('occurrence_date').eq('event_id', id).order('occurrence_date').throwOnError()).data.map((r) => r.occurrence_date);
  const setZone = (timezone: string) => user.from('profiles').update({ timezone }).eq('user_id', DEV_USER_ID).throwOnError();

  beforeAll(async () => {
    user = await signIn('dev@penciled.local');
  });
  afterEach(async () => {
    await setZone(NY);
    await user.from('events').delete().eq('title', TITLE);
  });

  it('is the one its owner had when it was added, and stays when the profile moves', async () => {
    const { id, timezone } = await add();
    expect(timezone).toBe(NY);
    await setZone(LONDON);
    await user.from('events').update({ title: TITLE, notes: 'edited' }).eq('id', id).throwOnError();
    expect((await user.from('events').select('timezone').eq('id', id).single().throwOnError()).data.timezone).toBe(NY);
    expect((await add()).timezone).toBe(LONDON);
  });

  it('takes the days marked done along when its times are set again in a new timezone', async () => {
    const { id } = await add({ weekdays: [0, 1, 2, 3, 4, 5, 6] });
    const { id: other } = await add();
    await mark(id, '2027-01-19', '2027-01-20', '2027-01-21');
    await mark(other, '2027-01-19');
    await user.from('events').update({ timezone: LONDON, starts_at: '2027-01-13T04:00:00Z' }).eq('id', id).throwOnError();
    expect(await marks(id)).toEqual(['2027-01-20', '2027-01-21', '2027-01-22']);
    expect(await marks(other)).toEqual(['2027-01-19']);
  });

  it('keeps every day marked done on a day the event is on, on both sides of a clock change', async () => {
    const { id } = await add({ starts_at: '2027-01-12T19:00:00Z' });
    const { id: daily } = await add({ starts_at: '2027-01-12T19:00:00Z', weekdays: [0, 1, 2, 3, 4, 5, 6] });
    await mark(id, '2027-02-02', '2027-04-06', '2027-04-13');
    await mark(daily, '2027-03-13', '2027-03-14');
    const moved = weeklyIn({ starts_at: '2027-01-12T19:00:00Z', weekdays: [2], repeat_until: null, timezone: NY }, 'Asia/Kolkata');
    expect(moved.weekdays).toEqual([3]);
    await user.from('events').update({ timezone: 'Asia/Kolkata', weekdays: moved.weekdays }).eq('id', id).throwOnError();
    await user.from('events').update({ timezone: 'Asia/Kolkata' }).eq('id', daily).throwOnError();
    expect(await marks(id)).toEqual(['2027-02-03', '2027-04-07', '2027-04-14']);
    expect(await marks(daily)).toEqual(['2027-03-14', '2027-03-15']);
  });

  it('quick add marks the event’s own day, and groups Undo by the day shown', async () => {
    const { id } = await add();
    await setZone(LONDON);
    const snap = await loadSnapshot(user, DEV_USER_ID, new Date('2027-01-18T12:00:00Z'));
    const plan = { action: 'done' as const, type: 'event' as const, id, title: TITLE, date: '2027-01-20', startsAt: '2027-01-20T03:00:00Z', perOccurrence: true, summary: 'done' };
    const { undo } = await execute(user, DEV_USER_ID, [plan], snap);
    expect(await marks(id)).toEqual(['2027-01-19']);
    expect(undoByDay(undo).map((d) => d.date)).toEqual(['2027-01-20']);

    const after = await loadSnapshot(user, DEV_USER_ID, new Date('2027-01-18T12:00:00Z'));
    const done = after.completions.find((c) => c.event_id === id)!;
    expect(done.occurrence_date).toBe('2027-01-20');
    const back = await execute(user, DEV_USER_ID, [{ ...plan, action: 'undone', completionIds: [done.id] }], after);
    expect(await marks(id)).toEqual([]);
    expect(undoByDay(back.undo).map((d) => d.date)).toEqual(['2027-01-20']);
    await undoChanges(user, back.undo);
    expect(await marks(id)).toEqual(['2027-01-19']);
  });
});
