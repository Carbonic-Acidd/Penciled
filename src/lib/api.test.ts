import { beforeEach, expect, it, vi } from 'vitest';
import { api } from './api';
import { isRetryable } from './outbox';
import { trackedFetch } from './online';
import { enter } from './session';

vi.mock('./online', () => ({ trackedFetch: vi.fn(async () => Response.json({ ok: true, user: { id: 'user-b', email: 'b@example.edu' } })), isNetworkError: () => false, isOnline: () => true, onBackOnline: () => {} }));

beforeEach(async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  await enter('sign-in', 'b@example.edu', 'password123');
  vi.mocked(trackedFetch).mockClear();
});

it('never sends a quick add typed by one user with another user’s session, and keeps it for later', async () => {
  const sent = api('/api/quick-add', { text: 'Lunch tomorrow' }, 'user-a');
  await expect(sent).rejects.toThrow();
  expect(isRetryable(await sent.catch((e: unknown) => e))).toBe(true);
  expect(trackedFetch).not.toHaveBeenCalled();
  await expect(api('/api/quick-add', { text: 'Lunch tomorrow' }, 'user-b')).resolves.toMatchObject({ ok: true });
});

it('says who it is on every request, so the server can refuse one meant for someone else', async () => {
  await api('/api/tokens');
  expect(vi.mocked(trackedFetch).mock.calls[0][1]?.headers).toMatchObject({ 'X-Penciled-User': 'user-b' });
});
