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
  afterAll(async () => {
    if (created.length) await service.from('events').delete().in('id', created);
  });

  it('adds an event with a quick-add token and fills learned defaults', async () => {
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');
    const res = await call(token, 'Generate club meeting');
    expect(res.status).toBe(200);
    const body = await res.json();
    created.push(body.id);
    expect(body.title).toBe('Generate club meeting');
    expect(body.filled).toEqual(expect.arrayContaining(['time', 'duration', 'location']));
    expect(body.summary).toMatch(/Generate club meeting · \w{3} 7pm–8pm · Curry Student Center/);
    const { data } = await service.from('events').select('user_id, source, location, duration_minutes').eq('id', body.id).single();
    expect(data).toEqual({ user_id: DEV_USER_ID, source: 'quick_add', location: 'Curry Student Center', duration_minutes: 60 });
  });

  it('preview returns the plan and writes nothing', async () => {
    const count = async (table: 'events' | 'coursework') =>
      (await service.from(table).select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID)).count;
    const before = [await count('events'), await count('coursework')];
    const token = await resetToken(service, DEV_USER_ID, 'quick_add');

    const event = await (await call(token, 'Generate club meeting', true)).json();
    expect(event).toMatchObject({ type: 'event', kind: 'event', title: 'Generate club meeting', time: '19:00', durationMinutes: 60, location: 'Curry Student Center', class: null });
    expect(event.filled).toEqual(expect.arrayContaining(['time', 'duration', 'location']));
    expect(event.id).toBeUndefined();

    const hw = await (await call(token, 'CS 3500 assignment due friday', true)).json();
    expect(hw).toMatchObject({ type: 'coursework', kind: 'assignment', time: '23:59', class: { name: 'CS 3500 Object-Oriented Design' } });

    expect([await count('events'), await count('coursework')]).toEqual(before);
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
    const other = await signIn('other@stayahead.local');
    const res = await call(await accessToken(other), 'Coffee chat tomorrow 3pm at Tatte');
    expect(res.status).toBe(200);
    const body = await res.json();
    created.push(body.id);
    const { data } = await service.from('events').select('user_id, location').eq('id', body.id).single();
    expect(data).toEqual({ user_id: OTHER_USER_ID, location: 'Tatte' });
  });

  it('validates the body', async () => {
    const other = await signIn('other@stayahead.local');
    expect((await call(await accessToken(other), '')).status).toBe(400);
  });
});
