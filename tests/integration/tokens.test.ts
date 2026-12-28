import { describe, expect, it } from 'vitest';
import { POST as quickAddPost } from '../../api/quick-add';
import { GET, POST } from '../../api/tokens';
import { createServiceClient } from '../../server/supabase';
import { resetToken } from '../../server/tokens';
import { TEST_SUMMARY } from '../../shared/quick-add';
import { accessToken, DEV_USER_ID, OTHER_USER_ID, signIn, supabaseUp } from './helpers';

const status = (auth?: string) => GET(new Request('http://localhost/api/tokens', { headers: auth ? { Authorization: `Bearer ${auth}` } : {} }));
const quickAdd = (auth: string, text: string) =>
  quickAddPost(new Request('http://localhost/api/quick-add', { method: 'POST', headers: { Authorization: `Bearer ${auth}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) }));

describe.skipIf(!supabaseUp)('GET /api/tokens and the Shortcut connection check', () => {
  const service = supabaseUp ? createServiceClient() : null!;
  const count = async (table: 'events' | 'coursework' | 'occurrence_completions') =>
    (await service.from(table).select('id', { count: 'exact', head: true }).eq('user_id', DEV_USER_ID)).count;
  const lastUsed = async () => (await service.from('user_secrets').select('quick_add_token_last_used_at').eq('user_id', DEV_USER_ID).single()).data!.quick_add_token_last_used_at;

  it('needs a session: no auth and a quick-add key are both 401', async () => {
    expect((await status()).status).toBe(401);
    const key = await resetToken(service, DEV_USER_ID, 'quick_add');
    expect((await status(key)).status).toBe(401);
  });

  it('a new key shows as made and unused, and the answer never holds a key or hash', async () => {
    const dev = await accessToken(await signIn('dev@penciled.local'));
    const issued = await (await POST(new Request('http://localhost/api/tokens', { method: 'POST', headers: { Authorization: `Bearer ${dev}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ purpose: 'quick_add' }) }))).json();
    const res = await status(dev);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.quickAdd).toEqual({ exists: true, createdAt: expect.any(String), lastUsedAt: null });
    expect(Date.now() - new Date(body.quickAdd.createdAt).getTime()).toBeLessThan(60_000);
    const { data } = await service.from('user_secrets').select('quick_add_token_hash').eq('user_id', DEV_USER_ID).single();
    const text = JSON.stringify(body);
    expect(text).not.toContain(issued.token);
    expect(text).not.toContain(data!.quick_add_token_hash);
  });

  it('"test" with a key answers "connected", writes nothing and records the use', async () => {
    const key = await resetToken(service, DEV_USER_ID, 'quick_add');
    expect(await lastUsed()).toBeNull();
    const before = [await count('events'), await count('coursework'), await count('occurrence_completions')];
    for (const text of ['test', 'Testing.', 'test Penciled']) {
      const res = await quickAdd(key, text);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ action: 'test', summary: TEST_SUMMARY, alert: TEST_SUMMARY });
    }
    expect([await count('events'), await count('coursework'), await count('occurrence_completions')]).toEqual(before);
    expect(Date.now() - new Date((await lastUsed())!).getTime()).toBeLessThan(60_000);

    const dev = await accessToken(await signIn('dev@penciled.local'));
    expect((await (await status(dev)).json()).quickAdd.lastUsedAt).toBe(await lastUsed());
  });

  it('a reset clears the last use; wrong, old and ICS keys record nothing', async () => {
    const old = await resetToken(service, DEV_USER_ID, 'quick_add');
    await quickAdd(old, 'test');
    const key = await resetToken(service, DEV_USER_ID, 'quick_add');
    expect(await lastUsed()).toBeNull();
    const ics = await resetToken(service, DEV_USER_ID, 'ics');
    for (const bad of [old, ics, `${key}x`]) expect((await quickAdd(bad, 'test')).status).toBe(401);
    expect(await lastUsed()).toBeNull();
  });

  it('the in-app bar (a session) doesn’t treat "test" as the check or record a use', async () => {
    await resetToken(service, DEV_USER_ID, 'quick_add');
    const dev = await accessToken(await signIn('dev@penciled.local'));
    const res = await quickAdd(dev, 'test');
    expect(res.status).toBe(422); // the rule parser: not a calendar request
    expect(await lastUsed()).toBeNull();
  });

  it('each user sees only their own key', async () => {
    await resetToken(service, DEV_USER_ID, 'quick_add');
    await service.from('user_secrets').update({ quick_add_token_hash: null, quick_add_token_created_at: null, quick_add_token_last_used_at: null }).eq('user_id', OTHER_USER_ID);
    const other = await accessToken(await signIn('other@penciled.local'));
    expect((await (await status(other)).json()).quickAdd).toEqual({ exists: false, createdAt: null, lastUsedAt: null });
  });
});
