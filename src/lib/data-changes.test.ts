import type { SupabaseClient } from '@supabase/supabase-js';
import { expect, it, vi } from 'vitest';
import type { Database } from '../../shared/database.types';
import { onDataChanges } from './data-changes';

function fakeClient() {
  let tell: (status: string) => void = () => {};
  const channel = { on: () => channel, subscribe: vi.fn((cb: typeof tell) => ((tell = cb), channel)) };
  const client = { channel: () => channel, removeChannel: vi.fn(), realtime: { setAuth: async () => {} } };
  return { client: client as unknown as SupabaseClient<Database>, channel, removeChannel: client.removeChannel, status: (s: string) => tell(s) };
}

it('reloads once the connection is back, but not when it first opens', async () => {
  const { client, channel, status } = fakeClient();
  const changed = vi.fn();
  onDataChanges(client, 'u1', changed);
  await vi.waitFor(() => expect(channel.subscribe).toHaveBeenCalled());
  status('SUBSCRIBED');
  expect(changed).not.toHaveBeenCalled();
  status('CHANNEL_ERROR');
  status('SUBSCRIBED');
  expect(changed).toHaveBeenCalledTimes(1);
});

it('never joins when stopped before the session is ready', async () => {
  const { client, channel } = fakeClient();
  onDataChanges(client, 'u1', vi.fn())();
  await new Promise((r) => setTimeout(r));
  expect(channel.subscribe).not.toHaveBeenCalled();
});
