import { expect, it, vi } from 'vitest';
import { api } from './api';
import { isRetryable } from './outbox';
import { trackedFetch } from './online';

vi.mock('./supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'b-token', user: { id: 'user-b' } } } }) } },
}));
vi.mock('./online', () => ({ trackedFetch: vi.fn(async () => new Response('{"ok":true}')), isNetworkError: () => false }));

it('never sends a quick add typed by one user with another user’s session, and keeps it for later', async () => {
  const sent = api('/api/quick-add', { text: 'Lunch tomorrow' }, 'user-a');
  await expect(sent).rejects.toThrow();
  expect(isRetryable(await sent.catch((e: unknown) => e))).toBe(true);
  expect(trackedFetch).not.toHaveBeenCalled();
  await expect(api('/api/quick-add', { text: 'Lunch tomorrow' }, 'user-b')).resolves.toEqual({ ok: true });
});
