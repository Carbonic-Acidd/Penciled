import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { onDataChanges } from '../../src/lib/data-changes';
import type { Database } from '../../shared/database.types';
import { DEV_USER_ID, OTHER_USER_ID, signIn, supabaseUp } from './helpers';

const QUIET_MS = 2_000;
const HEARD_MS = 10_000;

describe.skipIf(!supabaseUp)('live refresh', () => {
  let dev: SupabaseClient<Database>;
  let other: SupabaseClient<Database>;
  const heard = { dev: 0, other: 0, eavesdropper: 0, intruder: 0 };
  const stops: (() => void)[] = [];
  const titles: unknown[] = [];

  const event = async (client: SupabaseClient<Database>, title: string) =>
    (await client.from('events').insert({ title, starts_at: '2027-02-01T15:00:00Z' }).select('id').single().throwOnError()).data.id;
  const settled = () => new Promise((resolve) => setTimeout(resolve, QUIET_MS));
  const until = (who: keyof typeof heard, count: number) => vi.waitFor(() => expect(heard[who]).toBeGreaterThanOrEqual(count), { timeout: HEARD_MS });

  beforeAll(async () => {
    [dev, other] = await Promise.all([signIn('dev@penciled.local'), signIn('other@penciled.local')]);
    await Promise.all(([['dev', dev, DEV_USER_ID], ['other', other, OTHER_USER_ID]] as const).map(([who, client, id]) =>
      new Promise<void>((ready) => stops.push(onDataChanges(client, id, () => heard[who]++, ready)))));
    other.channel(`data-changes:${DEV_USER_ID}`, { config: { private: true } }).on('broadcast', { event: '*' }, () => heard.intruder++).subscribe();
    await new Promise<void>((ready) => {
      other.channel('data-changes').on('postgres_changes', { event: '*', schema: 'public' }, (change) => {
        heard.eavesdropper++;
        titles.push((change.new as { title?: string }).title);
      })
        .subscribe((status) => { if (status === 'SUBSCRIBED') ready(); });
    });
    for (const [who, client] of [['dev', dev], ['other', other]] as const) {
      await vi.waitFor(async () => {
        await event(client, `Live refresh warm-up ${who}`);
        expect(heard[who]).toBeGreaterThan(0);
        if (who === 'other') expect(heard.eavesdropper).toBeGreaterThan(0);
      }, { timeout: HEARD_MS, interval: 500 });
    }
    await event(other, 'Live refresh last warm-up');
    await vi.waitFor(() => expect(titles).toContain('Live refresh last warm-up'), { timeout: HEARD_MS });
    await settled();
  }, 40_000);

  afterAll(async () => {
    stops.forEach((stop) => stop());
    await Promise.all([dev, other].map((client) => client?.removeAllChannels()));
  });

  it('tells a user about their own delete, and no one else, even listening for everything or on that user’s channel', async () => {
    const id = await event(dev, 'Live refresh delete');
    await until('dev', heard.dev + 1);
    await settled();
    const before = { ...heard };
    await dev.from('events').delete().eq('id', id).throwOnError();
    await until('dev', before.dev + 1);
    await settled();
    expect(heard).toEqual({ ...before, dev: before.dev + 1 });
  }, 30_000);

  it('hears a delete in each table the calendar reads', async () => {
    const add = async <T extends { id: string }>(row: PromiseLike<{ data: T }>) => (await row).data.id;
    const dates = { start_date: '2027-01-07', end_date: '2027-04-30' };
    const semester = await add(dev.from('semesters').insert({ name: 'Live refresh', ...dates }).select('id').single().throwOnError());
    const cls = await add(dev.from('classes').insert({ name: 'Live refresh', semester_id: semester, ...dates }).select('id').single().throwOnError());
    const pattern = await add(dev.from('class_patterns').insert({ class_id: cls, kind: 'meeting', weekdays: [1], start_time: '10:00', end_time: '11:00' }).select('id').single().throwOnError());
    const work = await add(dev.from('coursework').insert({ class_id: cls, kind: 'assignment', title: 'Live refresh', due_at: '2027-02-01T15:00:00Z' }).select('id').single().throwOnError());
    const weekly = await event(dev, 'Live refresh weekly');
    const done = await add(dev.from('occurrence_completions').insert({ event_id: weekly, occurrence_date: '2027-02-01' }).select('id').single().throwOnError());
    const review = await add(dev.from('review_items').insert({ source: 'syllabus', kind: 'office_hours', class_id: cls, payload: {} }).select('id').single().throwOnError());
    await settled();
    for (const [table, id] of [
      ['occurrence_completions', done], ['events', weekly], ['review_items', review], ['class_patterns', pattern], ['coursework', work], ['classes', cls], ['semesters', semester],
    ] as const) {
      const before = heard.dev;
      await dev.from(table).delete().eq('id', id).throwOnError();
      await vi.waitFor(() => expect(heard.dev, table).toBeGreaterThan(before), { timeout: HEARD_MS });
    }
  }, 40_000);

  it('joins with a fresh token when the app opens on an expired session', async () => {
    const { data } = await (await signIn('dev@penciled.local')).auth.getSession();
    const saved = new Map([['session', JSON.stringify({ ...data.session, expires_at: 1 })]]);
    const sent: string[] = [];
    class Listening extends WebSocket {
      override send(frame: Parameters<WebSocket['send']>[0]) {
        sent.push(String(frame));
        super.send(frame);
      }
    }
    const client = createClient<Database>(process.env.SUPABASE_URL!, process.env.SUPABASE_ANON_KEY!, {
      auth: { storageKey: 'session', storage: { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => void saved.set(k, v), removeItem: (k) => void saved.delete(k) } },
      realtime: { transport: Listening },
    });
    const stop = await new Promise<() => void>((ready) => {
      const off = onDataChanges(client, DEV_USER_ID, () => {}, () => ready(off));
    });
    const joins = sent.filter((frame) => frame.includes('phx_join'));
    stop();
    expect(joins).toHaveLength(1);
    expect(joins[0]).toContain('access_token');
  }, 20_000);
});
