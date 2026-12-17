import { afterAll, describe, expect, it } from 'vitest';
import { POST } from '../../api/quick-add';
import { createServiceClient } from '../../server/supabase';
import { resetToken } from '../../server/tokens';
import { accessToken, DEV_USER_ID, OTHER_USER_ID, signIn, supabaseUp } from './helpers';

const call = (auth: string, text: string, preview?: boolean) =>
  POST(new Request('http://localhost/api/quick-add', { method: 'POST', headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text, preview }) }));

describe.skipIf(!supabaseUp)('POST /api/quick-add', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const created: string[] = [];
  const completions: string[] = [];
  afterAll(async () => {
    if (created.length) await service.from('events').delete().in('id', created);
    if (completions.length) await service.from('occurrence_completions').delete().in('id', completions);
  });
  const count = async (table: 'events' | 'coursework' | 'occurrence_completions') =>
    (await service.from(table).select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID)).count;

  it('adds an event with a quick-add token and fills learned defaults', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const res = await call(token, 'Generate club meeting');
    expect(res.status).toBe(200);
    const body = await res.json();
    created.push(body.id);
    expect(body.title).toBe('Generate club meeting');
    expect(body.filled).toEqual(expect.arrayContaining(['time', 'duration', 'location']));
    expect(body.summary).toMatch(/^Generate club meeting at Curry Student Center (\w{3} )?7–8pm$/);
    const { data } = await service.from('events').select('user_id, source, location, duration_minutes').eq('id', body.id).single();
    expect(data).toEqual({ user_id: DEV_USER_ID, source: 'quick_add', location: 'Curry Student Center', duration_minutes: 60 });
  });

  it('preview returns the plan and writes nothing', async () => {
    const before = [await count('events'), await count('coursework'), await count('occurrence_completions')];
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');

    const event = await (await call(token, 'Generate club meeting', true)).json();
    expect(event).toMatchObject({ type: 'event', kind: 'event', title: 'Generate club meeting', time: '19:00', durationMinutes: 60, location: 'Curry Student Center', class: null });
    expect(event.filled).toEqual(expect.arrayContaining(['time', 'duration', 'location']));
    expect(event.id).toBeUndefined();

    const hw = await (await call(token, 'CS 3500 assignment due friday', true)).json();
    expect(hw).toMatchObject({ type: 'coursework', kind: 'assignment', time: '23:59', class: { name: 'CS 3500 Object-Oriented Design' } });

    // An exam with no time starts when the class meets that day and lasts the meeting (MATH 2331 Thu 10:30–11:35).
    const exam = await (await call(token, 'lin alg exam thursday', true)).json();
    expect(exam).toMatchObject({ action: 'add', type: 'coursework', kind: 'exam', time: '10:30', durationMinutes: 65, class: { name: 'MATH 2331 Linear Algebra' } });

    const done = await (await call(token, 'cs 3500 class canceled thursday', true)).json();
    expect(done).toMatchObject({ action: 'done', type: 'class', id: 'c0000000-0000-0000-0000-000000000001', perOccurrence: true });

    expect([await count('events'), await count('coursework'), await count('occurrence_completions')]).toEqual(before);
  });

  it('marks a canceled class meeting done for that date only', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const res = await call(token, 'cs 3500 class canceled thursday');
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ action: 'done', type: 'class', perOccurrence: true, summary: expect.stringMatching(/^Marked done: CS\s3500/) });
    expect(new Date(`${body.date}T00:00:00Z`).getUTCDay()).toBe(4);
    expect(body.url).toMatch(new RegExp(`open=class:c0000000-0000-0000-0000-000000000001:${body.date}T\\d{2}:45:00\\.000Z`));
    const { data } = await service.from('occurrence_completions').select('id, user_id, class_id, occurrence_date').eq('class_id', 'c0000000-0000-0000-0000-000000000001').eq('occurrence_date', body.date).single();
    completions.push(data!.id);
    expect(data).toMatchObject({ user_id: DEV_USER_ID, occurrence_date: body.date });
    expect((await call(token, 'cs 3500 class canceled thursday')).status).toBe(409);
  });

  it('writes nothing for gibberish', async () => {
    const before = [await count('events'), await count('coursework'), await count('occurrence_completions')];
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const res = await call(token, 'um');
    expect(res.status).toBe(422);
    expect((await res.json()).error).toBeTruthy();
    expect([await count('events'), await count('coursework'), await count('occurrence_completions')]).toEqual(before);
  });

  it('rejects a wrong or reset token', async () => {
    const old = await resetToken(service, DEV_USER_ID, 'quick_add');
    await resetToken(service, DEV_USER_ID, 'quick_add');
    expect((await call(old, 'x')).status).toBe(401);
    expect((await call('not-a-real-token-but-long-enough', 'x')).status).toBe(401);
  });

  it('an ICS token cannot be used for quick add', async () => {
    const ics = await resetToken(service, DEV_USER_ID, 'ics');
    expect((await call(ics, 'Coffee tomorrow')).status).toBe(401);
  });

  it('accepts a session JWT and writes only for that user', async () => {
    const other = await signIn('other@penciled.local');
    const res = await call(await accessToken(other), 'Coffee chat tomorrow 3pm at Tatte');
    expect(res.status).toBe(200);
    const body = await res.json();
    created.push(body.id);
    const { data } = await service.from('events').select('user_id, location').eq('id', body.id).single();
    expect(data).toEqual({ user_id: OTHER_USER_ID, location: 'Tatte' });
  });

  it('validates the body', async () => {
    const other = await signIn('other@penciled.local');
    expect((await call(await accessToken(other), '')).status).toBe(400);
  });
});
