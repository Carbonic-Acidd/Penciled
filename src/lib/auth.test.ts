import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const client = vi.hoisted(() => ({
  missing: false,
  token: undefined as string | undefined,
  listeners: new Set<(event: string) => void>(),
}));
vi.mock('./auth-client', () => {
  if (client.missing) throw new Error('Failed to fetch dynamically imported module');
  return {
    authClient: {
      getSession: async () => ({ data: { session: client.token ? { access_token: client.token } : null } }),
      onAuthStateChange: (listener: (event: string) => void) => {
        client.listeners.add(listener);
        return { data: { subscription: { unsubscribe: () => client.listeners.delete(listener) } } };
      },
    },
  };
});
vi.mock('./supabase-env', () => ({ ANON_KEY: 'anon' }));
const sent = vi.hoisted(() => vi.fn(async (_input: unknown, _init?: RequestInit) => new Response()));
vi.mock('./online', () => ({ trackedFetch: sent }));

beforeEach(() => {
  vi.resetModules();
  client.missing = false;
  client.token = undefined;
  client.listeners.clear();
});
afterEach(() => sent.mockClear());

it('hears about signing out even when it started listening before the sign-in code had loaded, or it failed to load once', async () => {
  client.missing = true;
  const { auth } = await import('./auth');
  const heard: string[] = [];
  const stop = auth.onAuthStateChange((event) => void heard.push(event));
  await expect(auth.getSession()).rejects.toThrow();
  client.missing = false;
  vi.resetModules();
  await auth.getSession();
  client.listeners.forEach((listener) => listener('SIGNED_OUT'));
  expect(heard).toEqual(['SIGNED_OUT']);
  stop();
  expect(client.listeners.size).toBe(0);
});

it('sends requests as the signed-in user, and with only the public key when signed out', async () => {
  const { authedFetch } = await import('./auth');
  const authorization = () => new Headers(sent.mock.lastCall![1]!.headers).get('Authorization');
  await authedFetch('/rest/v1/events');
  expect(authorization()).toBe('Bearer anon');
  client.token = 'mine';
  await authedFetch('/rest/v1/events', { headers: { Prefer: 'count=exact' } });
  expect(authorization()).toBe('Bearer mine');
  expect(new Headers(sent.mock.lastCall![1]!.headers).get('Prefer')).toBe('count=exact');
});
