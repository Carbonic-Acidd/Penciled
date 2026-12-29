import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEPT_KEY } from '../components/sketch-keyboard/keyboard-words';
import { signOut } from './sign-out';

const auth = vi.hoisted(() => ({ listener: (_event: string) => {} }));
const outbox = vi.hoisted(() => ({ notIn: [] as object[] }));
const calls: string[] = [];
const scopes: unknown[] = [];
let deleteResult: () => Promise<{ error: Error | null }>;

vi.mock('./cache', () => ({ clearCache: async () => void calls.push('clearCache') }));
vi.mock('./outbox', () => ({ clearOutbox: async () => void calls.push('clearOutbox'), stopOutbox: () => void calls.push('stopOutbox'), notIn: () => outbox.notIn }));
const marks = vi.hoisted(() => ({ notIn: 0 }));
vi.mock('./waiting-marks', () => ({ clearMarks: async () => void calls.push('clearMarks'), stopMarks: () => void calls.push('stopMarks'), marksNotIn: () => marks.notIn }));
vi.mock('./supabase', () => ({
  supabase: {
    from: (table: string) => ({
      delete: () => ({
        eq: (col: string, value: string) => {
          calls.push(`delete ${table} ${col}=${value}`);
          return deleteResult();
        },
      }),
    }),
    auth: {
      signOut: async (options?: { scope: string }) => (scopes.push(options?.scope), calls.push('auth.signOut'), { error: null }),
      onAuthStateChange: (cb: (event: string) => void) => void (auth.listener = cb),
    },
  },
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
    expect(calls.indexOf(`delete push_subscriptions endpoint=${endpoint}`)).toBeLessThan(calls.indexOf('auth.signOut'));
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

  it('asks before dropping done marks that have not saved, and stays signed in on No', async () => {
    marks.notIn = 1;
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    await expect(signOut()).resolves.toBe(false);
    marks.notIn = 0;
    expect(confirm).toHaveBeenCalledWith('An item you checked off is still waiting to save. Sign out and drop that change?');
    expect(calls).toEqual([]);
  });

  it('leaves the other devices signed in', async () => {
    device(undefined);
    scopes.length = 0;
    await expect(signOut()).resolves.toBe(true);
    expect(scopes).toEqual(['local']);
  });

  it('still unsubscribes and signs out when the delete never answers', async () => {
    vi.useFakeTimers();
    subscribed();
    deleteResult = () => new Promise(() => {});
    const done = signOut();
    await vi.advanceTimersByTimeAsync(5000);
    await expect(done).resolves.toBe(true);
    expect(calls).toContain('unsubscribe');
    expect(calls).toContain('auth.signOut');
  });

  it('still unsubscribes and signs out when the delete fails', async () => {
    subscribed();
    deleteResult = () => Promise.reject(new TypeError('Failed to fetch'));
    await expect(signOut()).resolves.toBe(true);
    expect(calls).toEqual(expect.arrayContaining(['unsubscribe', 'auth.signOut']));
  });

  it.each([['no service worker registration', undefined], ['a registration without push', {}], ['no subscription', { pushManager: { getSubscription: async () => null } }]])(
    'signs out on a device with %s',
    async (_name, registration) => {
      device(registration);
      await expect(signOut()).resolves.toBe(true);
      expect(calls).toEqual(expect.arrayContaining(['clearCache', 'clearOutbox', 'clearMarks', 'auth.signOut']));
    },
  );

  it('forgets kept words and unsubscribes when signed out some other way', async () => {
    subscribed();
    localStorage.setItem(KEPT_KEY, '["Tatte"]');
    auth.listener('SIGNED_OUT');
    await tick();
    expect(store.has(KEPT_KEY)).toBe(false);
    expect(calls).toContain('unsubscribe');
  });

  it('keeps quick adds and done marks waiting on the device when the session ends by itself, and forgets the saved copy', async () => {
    device(undefined);
    auth.listener('SIGNED_OUT');
    await tick();
    expect(calls).toEqual(expect.arrayContaining(['clearCache', 'stopOutbox', 'stopMarks']));
    expect(calls).not.toContain('clearOutbox');
    expect(calls).not.toContain('clearMarks');
  });
});
