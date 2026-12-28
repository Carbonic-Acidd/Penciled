import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { icsForUser } from '../../server/ics/feed';
import { loadSnapshot } from '../../server/quick-add/context';
import { execute } from '../../server/quick-add/execute';
import { moveSaid } from '../../server/quick-add/move-said';
import { quickAdd } from '../../server/quick-add/quick-add';
import { createServiceClient } from '../../server/supabase';
import { quickAddResultSchema } from '../../shared/quick-add';
import { undoBatch, undoByDay } from '../../shared/quick-add-undo';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time';
import { DEV_USER_ID, SEMESTER_ID, signIn, supabaseUp } from './helpers';

vi.mock('../../server/gemini', () => ({ geminiEnabled: () => false, geminiJson: async () => null }));

const TZ = 'America/New_York';
const CLASS = 'WOMB 9341 Marsupial Studies';
const CLUB = 'Wombat club';

describe.skipIf(!supabaseUp)('quick add: moving one meeting', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const today = todayIn(TZ);
  const next = addDays(today, 14 - weekdayOf(today) + 3);
  const friday = addDays(next, 2);
  const said = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric' });
  const at = (date: string, time: string) => zonedToUtc(date, time, TZ).toISOString();
  let classId = '';
  let clubId = '';

  const moved = async () => (await service.from('events').select('id, title, starts_at, duration_minutes, location, color, notes, link, repeat').eq('user_id', DEV_USER_ID).in('title', [CLASS, CLUB]).eq('repeat', 'once')).data!
    .map((e) => ({ ...e, starts_at: new Date(e.starts_at).toISOString() }));
  const marks = async () => (await service.from('occurrence_completions').select('class_id, event_id, occurrence_date, occurrence_time').or(`class_id.eq.${classId},event_id.eq.${clubId}`)).data;
  const say = (text: string) => quickAdd(service, DEV_USER_ID, text, { push: false });

  beforeAll(async () => {
    const cls = await service.from('classes')
      .insert({ user_id: DEV_USER_ID, semester_id: SEMESTER_ID, name: CLASS, color: '#0a0b0c', location: 'Burrow 1', start_date: addDays(today, -30), end_date: addDays(today, 60) }).select('id').single().throwOnError();
    classId = cls.data.id;
    await service.from('class_patterns').insert({ user_id: DEV_USER_ID, class_id: classId, weekdays: [3], start_time: '08:00', end_time: '09:05', location: 'Burrow 2' }).throwOnError();
    const club = await service.from('events').insert({
      user_id: DEV_USER_ID, title: CLUB, starts_at: at(addDays(next, -14), '18:00'), duration_minutes: 45, repeat: 'weekly', weekdays: [3], repeat_until: addDays(today, 60),
      location: 'Den', color: '#abcdef', notes: 'Bring roots', link: 'https://wombat.example',
    }).select('id').single().throwOnError();
    clubId = club.data.id;
  });
  afterEach(async () => {
    await service.from('occurrence_completions').delete().or(`class_id.eq.${classId},event_id.eq.${clubId}`);
    await service.from('events').delete().eq('user_id', DEV_USER_ID).in('title', [CLASS, CLUB]).eq('repeat', 'once');
    await service.from('quick_add_batches').delete().eq('user_id', DEV_USER_ID);
  });
  afterAll(async () => {
    await service.from('events').delete().eq('id', clubId);
    await service.from('classes').delete().eq('id', classId);
  });

  it('a class: the old meeting is done, the new one is an event, and the feed follows', async () => {
    const result = await say(`move marsupial studies ${said(next)} to 3pm`);
    expect(await moved()).toEqual([{
      id: result.items[0].id, title: CLASS, starts_at: at(next, '15:00'), duration_minutes: 65, location: 'Burrow 2', color: '#0a0b0c', notes: null, link: null, repeat: 'once',
    }]);
    expect(await marks()).toEqual([{ class_id: classId, event_id: null, occurrence_date: next, occurrence_time: '08:00:00' }]);
    expect(result.items).toMatchObject([{ action: 'move', type: 'event', date: next, color: '#0a0b0c', moved: { key: `class:${classId}:${at(next, '08:00')}`, from: at(next, '08:00'), to: at(next, '15:00') } }]);
    const feed = (await icsForUser(service, DEV_USER_ID)).replace(/\r\n /g, '');
    expect(feed).toContain(`EXDATE;TZID=${TZ}:${next.replaceAll('-', '')}T080000`);
    expect(feed.match(/SUMMARY:WOMB 9341/g)).toHaveLength(2);
  });

  it('a weekly event, and one Undo from the saved batch takes both back without asking which day', async () => {
    const result = await say(`push wombat club ${said(next)} to ${said(friday)}`);
    expect(await moved()).toMatchObject([{ starts_at: at(friday, '18:00'), duration_minutes: 45, location: 'Den', color: '#abcdef', notes: 'Bring roots', link: 'https://wombat.example' }]);
    expect(await marks()).toEqual([{ class_id: null, event_id: clubId, occurrence_date: next, occurrence_time: null }]);
    expect(undoByDay(result.undo)).toHaveLength(1);

    const { data } = await service.from('quick_add_batches').select('result').eq('id', result.undoId!).single().throwOnError();
    const stored = quickAddResultSchema.parse(data.result);
    expect(stored.items[0].moved).toEqual(result.items[0].moved);
    expect(await undoBatch(await signIn('dev@penciled.local'), stored)).toMatchObject({ failed: false, message: '' });
    expect(await moved()).toEqual([]);
    expect(await marks()).toEqual([]);
  });

  it('keeps both halves when the moved one was changed since', async () => {
    const result = await say(`move marsupial studies ${said(next)} to 3pm`);
    await service.from('events').update({ location: 'Den 4', updated_at: new Date(Date.now() + 60_000).toISOString() }).eq('id', result.items[0].id).throwOnError();
    const later = { ...result, savedAt: new Date(Date.now() - 60_000).toISOString() };
    expect(await undoBatch(await signIn('dev@penciled.local'), later)).toMatchObject({ message: 'Nothing was undone: it was all changed since.' });
    expect(await moved()).toHaveLength(1);
    expect(await marks()).toHaveLength(1);
  });

  it('leaves nothing behind when the old meeting can’t be marked done', async () => {
    const snap = await loadSnapshot(service, DEV_USER_ID, new Date());
    const plans = moveSaid(`move marsupial studies ${said(next)} to 3pm`, snap)!;
    const broken = plans.map((plan) => ('occurrence' in plan ? { ...plan, occurrence: { ...plan.occurrence, id: randomUUID() } } : plan));
    await expect(execute(service, DEV_USER_ID, broken, snap)).rejects.toBeTruthy();
    expect(await moved()).toEqual([]);
    expect(await marks()).toEqual([]);
  });
});
