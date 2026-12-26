import type { SupabaseClient } from '@supabase/supabase-js';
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
      other.channel('data-changes').on('postgres_changes', { event: '*', schema: 'public' }, () => heard.eavesdropper++)
        .subscribe((status) => { if (status === 'SUBSCRIBED') ready(); });
    });
    for (const [who, client] of [['dev', dev], ['other', other]] as const) {
      await vi.waitFor(async () => {
        await event(client, `Live refresh warm-up ${who}`);
        expect(heard[who]).toBeGreaterThan(0);
        if (who === 'other') expect(heard.eavesdropper).toBeGreaterThan(0);
      }, { timeout: HEARD_MS, interval: 500 });
    }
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
});
