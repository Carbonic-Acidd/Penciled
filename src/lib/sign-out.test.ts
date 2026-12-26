import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEPT_KEY } from '../components/sketch-keyboard/keyboard-words';
import { signOut } from './sign-out';

const session = vi.hoisted(() => ({ ended: () => {} }));
const outbox = vi.hoisted(() => ({ notIn: [] as object[] }));
const calls: string[] = [];
let deleteResult: () => Promise<{ error: Error | null }>;

vi.mock('./cache', () => ({ clearCache: async () => void calls.push('clearCache') }));
vi.mock('./outbox', () => ({ clearOutbox: async () => void calls.push('clearOutbox'), stopOutbox: () => void calls.push('stopOutbox'), notIn: () => outbox.notIn }));
vi.mock('./db', () => ({
  db: {
    from: (table: string) => ({
      delete: () => ({
        eq: (col: string, value: string) => {
          calls.push(`delete ${table} ${col}=${value}`);
          return deleteResult();
        },
      }),
    }),
  },
}));
vi.mock('./session', () => ({
  leave: async () => void calls.push('leave'),
  onSignedOut: (listener: () => void) => void (session.ended = listener),
}));

const endpoint = 'https://fcm.googleapis.com/fcm/send/abc';
const store = new Map<string, string>();
const tick = () => new Promise((r) => setTimeout(r, 0));

function device(registration: object | undefined) {
  vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => registration } });
}
function subscribed() {
  device({ pushManager: { getSubscription: async () => ({ endpoint, unsubscribe: async () => (calls.push('unsubscribe'), true) }) } });
}

beforeEach(() => {
  calls.length = 0;
  store.clear();
  deleteResult = async () => ({ error: null });
  vi.stubGlobal('localStorage', { removeItem: (k: string) => store.delete(k), setItem: (k: string, v: string) => store.set(k, v) });
});
afterEach(() => vi.useRealTimers());

describe('signOut', () => {
  it("drops this device's push subscription while still signed in, and forgets kept words", async () => {
    subscribed();
    localStorage.setItem(KEPT_KEY, '["Tatte"]');
    await expect(signOut()).resolves.toBe(true);
    expect(calls).toContain('unsubscribe');
    expect(calls.indexOf(`delete push_subscriptions endpoint=${endpoint}`)).toBeGreaterThanOrEqual(0);
    expect(calls.indexOf(`delete push_subscriptions endpoint=${endpoint}`)).toBeLessThan(calls.indexOf('leave'));
    expect(store.has(KEPT_KEY)).toBe(false);
  });

  it('asks before dropping adds that have not gone in, and stays signed in on No', async () => {
    outbox.notIn = [{}, {}];
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    await expect(signOut()).resolves.toBe(false);
    outbox.notIn = [];
    expect(confirm).toHaveBeenCalledWith('2 quick adds are still waiting to go in. Sign out and drop them?');
    expect(calls).toEqual([]);
  });

  it('still unsubscribes and signs out when the delete never answers', async () => {
    vi.useFakeTimers();
    subscribed();
    deleteResult = () => new Promise(() => {});
    const done = signOut();
    await vi.advanceTimersByTimeAsync(5000);
    await expect(done).resolves.toBe(true);
    expect(calls).toContain('unsubscribe');
    expect(calls).toContain('leave');
  });

  it('still unsubscribes and signs out when the delete fails', async () => {
    subscribed();
    deleteResult = () => Promise.reject(new TypeError('Failed to fetch'));
    await expect(signOut()).resolves.toBe(true);
    expect(calls).toEqual(expect.arrayContaining(['unsubscribe', 'leave']));
  });

  it.each([['no service worker registration', undefined], ['a registration without push', {}], ['no subscription', { pushManager: { getSubscription: async () => null } }]])(
    'signs out on a device with %s',
    async (_name, registration) => {
      device(registration);
      await expect(signOut()).resolves.toBe(true);
      expect(calls).toEqual(expect.arrayContaining(['clearCache', 'clearOutbox', 'leave']));
    },
  );

  it('forgets kept words and unsubscribes when signed out some other way', async () => {
    subscribed();
    localStorage.setItem(KEPT_KEY, '["Tatte"]');
    session.ended();
    await tick();
    expect(store.has(KEPT_KEY)).toBe(false);
    expect(calls).toContain('unsubscribe');
  });

  it('keeps quick adds waiting on the device when the session ends by itself, and forgets the saved copy', async () => {
    device(undefined);
    session.ended();
    await tick();
    expect(calls).toEqual(expect.arrayContaining(['clearCache', 'stopOutbox']));
    expect(calls).not.toContain('clearOutbox');
  });
});
