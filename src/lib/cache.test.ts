import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache, findCached, goneError, invalidateAll, NOT_SAVED, read, refetch, revalidate, saveAhead, setCacheStorage, settled, startCache, subscribe, watch, type CacheStorage, type Saved } from './cache';
import { isOnline, trackedFetch } from './online';

/** The device storage, as a Map. */
function memoryStorage() {
  const rows = new Map<string, Saved>();
  const storage: CacheStorage = {
    all: async () => [...rows.values()],
    put: async (e) => void rows.set(e.key, e),
    remove: async (key) => void rows.delete(key),
    clear: async () => void rows.clear(),
  };
  return { rows, storage };
}

/** A fetch the test settles by hand. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

async function goOffline() {
  vi.stubGlobal('fetch', () => Promise.reject(new TypeError('Failed to fetch')));
  await trackedFetch('/api/health').catch(() => {});
  expect(isOnline()).toBe(false);
}
async function goOnline() {
  vi.stubGlobal('fetch', async () => new Response('{}'));
  await trackedFetch('/api/health');
  expect(isOnline()).toBe(true);
}

let device: ReturnType<typeof memoryStorage>;
const unwatch: (() => void)[] = [];
const show = (...args: Parameters<typeof watch>) => unwatch.push(watch(...args));
const hideAll = () => unwatch.splice(0).forEach((u) => u());

beforeEach(async () => {
  device = memoryStorage();
  setCacheStorage(device.storage);
  await clearCache();
  await startCache('user-a');
});
afterEach(async () => {
  hideAll();
  await goOnline();
  vi.unstubAllGlobals();
});

describe('cache', () => {
  it('asks again when told to reload, instead of waiting for a fetch that started before', async () => {
    const [before, after] = [deferred<string>(), deferred<string>()];
    const fetch = vi.fn().mockReturnValueOnce(before.promise).mockReturnValueOnce(after.promise);
    show('due-soon', fetch);
    void refetch('due-soon');
    expect(fetch).toHaveBeenCalledTimes(2);
    after.resolve('today');
    await tick();
    before.resolve('yesterday');
    await tick();
    expect(read('due-soon').data).toBe('today');
  });

  it('draws a screen seen before at once, without fetching again while fresh', async () => {
    const fetch = vi.fn(async () => ['Fall 2026']);
    show('semesters', fetch);
    await tick();
    expect(read('semesters').data).toEqual(['Fall 2026']);
    hideAll();

    show('semesters', fetch);
    expect(read('semesters').data).toEqual(['Fall 2026']);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('settles once every fetch on screen has finished, failed ones and ones started meanwhile included', async () => {
    const [first, second] = [deferred<number>(), deferred<number>()];
    const answers = [first, second];
    show('class-count', () => answers.shift()!.promise);
    let done = false;
    const all = settled().then(() => (done = true));
    invalidateAll();
    first.resolve(1);
    await tick();
    expect(done).toBe(false);
    second.reject(new Error('boom'));
    await all;
    expect(read('class-count').error).toBe('boom');
  });

  it('shares one fetch between screens showing the same key', async () => {
    const d = deferred<number>();
    const fetch = vi.fn(() => d.promise);
    show('class-count', fetch);
    show('class-count', fetch);
    void revalidate('class-count');
    d.resolve(3);
    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(read('class-count').data).toBe(3);
  });

  it('a data change refetches what is on screen, but tells it only when the data really changed', async () => {
    let rows = [{ id: 1, title: 'Lab report' }];
    const fetch = vi.fn(async () => structuredClone(rows));
    show('due-soon:tz:2026-12-18', fetch);
    await tick();
    const first = read('due-soon:tz:2026-12-18').data;
    const listener = vi.fn();
    subscribe('due-soon:tz:2026-12-18', listener);

    invalidateAll();
    await tick();
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(listener).not.toHaveBeenCalled();
    expect(read('due-soon:tz:2026-12-18').data).toBe(first); // same object: nothing re-renders

    rows = [{ id: 1, title: 'Lab report v2' }];
    invalidateAll();
    await tick();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(read('due-soon:tz:2026-12-18').data).toEqual(rows);
  });

  it('a key off screen is only marked stale, and fetched when it is shown again', async () => {
    const fetch = vi.fn(async () => 'v');
    show('class:1', fetch);
    await tick();
    hideAll();
    invalidateAll();
    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    show('class:1', fetch);
    expect(read('class:1').data).toBe('v'); // still drawn from the cache while it refreshes
    await tick();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('a slow fetch from before a change never overwrites the newer data', async () => {
    const slow = deferred<string>();
    const fetch = vi.fn().mockReturnValueOnce(slow.promise).mockResolvedValueOnce('new');
    show('semesters', fetch);
    invalidateAll(); // a change while the first fetch is out
    await tick();
    expect(read('semesters').data).toBe('new');
    slow.resolve('old');
    await tick();
    expect(read('semesters').data).toBe('new');
  });

  it('offline, a failed fetch keeps the saved copy; a screen never saved says so', async () => {
    show('semesters', async () => ['Fall 2026']);
    await tick();
    hideAll();
    await goOffline();
    invalidateAll();
    show('semesters', () => Promise.reject(new Error('TypeError: Failed to fetch')));
    show('class:never-opened', () => Promise.reject(new Error('TypeError: Failed to fetch')));
    await tick();
    expect(read('semesters')).toMatchObject({ data: ['Fall 2026'], error: null });
    expect(read('class:never-opened')).toMatchObject({ data: undefined, error: NOT_SAVED });
  });

  it('online, a failed fetch shows its error but keeps the data', async () => {
    const fetch = vi.fn().mockResolvedValueOnce(['Fall 2026']).mockRejectedValueOnce(new Error('JWT expired'));
    show('semesters', fetch);
    await tick();
    invalidateAll();
    await tick();
    expect(read('semesters')).toMatchObject({ data: ['Fall 2026'], error: 'JWT expired' });
  });

  it('shows the message of a supabase-js error, which is a plain object', async () => {
    show('semesters', () => Promise.reject({ message: 'permission denied for table semesters', code: '42501' }));
    await tick();
    expect(read('semesters').error).toBe('permission denied for table semesters');
  });

  it('keeps at most a couple dozen calendar ranges in memory, never one on screen', async () => {
    show('calendar:tz:now', async () => 'now');
    for (let i = 0; i < 30; i++) {
      unwatch.push(watch(`calendar:tz:${i}`, async () => i));
      await tick();
      unwatch.pop()!();
    }
    show('calendar:tz:last', async () => 'last');
    expect(read('calendar:tz:now').data).toBe('now');
    expect(read('calendar:tz:29').data).toBe(29);
    expect(read('calendar:tz:0').data).toBeUndefined();
  });
});

describe('saved on the device', () => {
  it('saves keys with `keep` for their owner, and only the most recent few of a group', async () => {
    show('semesters', async () => ['Fall 2026']); // memory only
    for (const month of ['10', '11', '12', '01']) {
      show(`calendar:tz:2026-${month}`, async () => ({ month }), { keep: 3 });
      await tick();
      await new Promise((r) => setTimeout(r, 2)); // each viewed a moment after the last
    }
    expect([...device.rows.keys()].sort()).toEqual(['calendar:tz:2026-01', 'calendar:tz:2026-11', 'calendar:tz:2026-12']);
    expect(device.rows.get('calendar:tz:2026-12')?.owner).toBe('user-a');
  });

  it('a reopened app draws from the saved copy first, then refreshes it', async () => {
    show('class:1', async () => 'saved', { keep: 20 });
    await tick();
    hideAll();
    await clearCacheMemoryOnly();
    await startCache('user-a');
    expect(read('class:1').data).toBe('saved');
    const fetch = vi.fn(async () => 'fresh');
    show('class:1', fetch, { keep: 20 });
    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(read('class:1').data).toBe('fresh');
  });

  it('saves what a screen without `keep` loaded once one with `keep` shows it, though it is still fresh', async () => {
    const fetch = vi.fn(async () => 'december');
    show('calendar:dec', fetch, { keep: 0 });
    await tick();
    expect(device.rows.size).toBe(0);
    hideAll();
    show('calendar:dec', fetch, { keep: 3 });
    expect(device.rows.get('calendar:dec')?.data).toBe('december');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('a screen without `keep` brings a copy already on the device up to date', async () => {
    await clearCache();
    device.rows.set('calendar:dec', { key: 'calendar:dec', owner: 'user-a', data: 'old', at: 1, usedAt: 1 });
    await startCache('user-a');
    show('calendar:dec', async () => 'new', { keep: 0 });
    await tick();
    expect(device.rows.get('calendar:dec')?.data).toBe('new');
  });

  it('screens without `keep` never push out a saved range, even on one that was saved before', async () => {
    let version = 1;
    for (const key of ['calendar:1', 'calendar:2', 'calendar:3']) {
      show(key, async () => `${key} v${version}`, { keep: 2 });
      await tick();
      await new Promise((r) => setTimeout(r, 2));
      hideAll();
    }
    const saved = [...device.rows.keys()];
    expect(saved).toHaveLength(2);
    version = 2;
    invalidateAll();
    for (const key of ['calendar:1', 'calendar:4']) {
      show(key, async () => `${key} v${version}`, { keep: 0 });
      await tick();
      await new Promise((r) => setTimeout(r, 2));
      hideAll();
    }
    expect([...device.rows.keys()].sort()).toEqual(saved.sort());
  });

  it('finds a saved range that covers one never saved itself', async () => {
    show('calendar:tz:2026-11-29:2027-01-02', async () => 'december', { keep: 3 });
    show('calendar:tz:2026-10-25:2026-12-05', async () => 'november', { keep: 3 });
    await tick();
    const covers = (from: string, to: string) => (k: string) => {
      const [, , f, t] = k.split(':');
      return f <= from && t >= to;
    };
    expect(findCached(covers('2026-12-13', '2026-12-19'))?.data).toBe('december');
    expect(findCached(covers('2027-01-10', '2027-01-16'))).toBeUndefined();
  });

  it('of two copies that cover a range, the one fetched last wins', async () => {
    const any = () => true;
    await saveAhead('calendar-ahead:tz:a:b', async () => 'ahead', 0);
    await new Promise((r) => setTimeout(r, 2));
    show('calendar:tz:a:b', async () => 'opened later', { keep: 3 });
    await tick();
    expect(findCached(any)?.data).toBe('opened later');
    await new Promise((r) => setTimeout(r, 2));
    invalidateAll();
    await saveAhead('calendar-ahead:tz:a:b', async () => 'ahead again', 0);
    expect(findCached(any)).toEqual({ key: 'calendar-ahead:tz:a:b', data: 'ahead again' });
  });

  it('a deleted class drops its copy instead of showing it', async () => {
    show('class:1', async () => 'Herpetology', { keep: 20 });
    await tick();
    hideAll();
    show('class:1', () => Promise.reject(goneError('Couldn’t open this class.')), { keep: 20 });
    invalidateAll();
    await tick();
    expect(read('class:1')).toMatchObject({ data: undefined, error: 'Couldn’t open this class.' });
    expect(device.rows.has('class:1')).toBe(false);
  });

  it('another user never sees the saved copy, and sign-out clears it', async () => {
    show('class:1', async () => 'user A’s class', { keep: 20 });
    await tick();
    hideAll();

    await startCache('user-b');
    expect(read('class:1').data).toBeUndefined();
    await tick();
    expect(device.rows.size).toBe(0); // user A's rows are gone from the device

    show('class:2', async () => 'user B’s class', { keep: 20 });
    await tick();
    await clearCache();
    expect(read('class:2').data).toBeUndefined();
    expect(device.rows.size).toBe(0);
  });
});

describe('a range saved ahead', () => {
  const AHEAD = 'calendar-ahead:tz:2026-11-01:2027-06-05';
  const opened = () => [...device.rows.keys()].filter((k) => k.startsWith('calendar:'));

  it('stays on the device beside the last few ranges opened, and replaces the one before it', async () => {
    await saveAhead('calendar-ahead:tz:2026-10-01:2027-05-01', async () => 'old', 0);
    for (const month of ['10', '11', '12', '01']) {
      show(`calendar:tz:2026-${month}`, async () => month, { keep: 3 });
      await tick();
      await new Promise((r) => setTimeout(r, 2));
    }
    await saveAhead(AHEAD, async () => 'semester', 0);
    expect(opened()).toHaveLength(3);
    expect([...device.rows.keys()].filter((k) => !k.startsWith('calendar:'))).toEqual([AHEAD]);
  });

  it('is fetched again only after a change, and not more often than asked', async () => {
    const fetch = vi.fn(async () => 'semester');
    expect(await saveAhead(AHEAD, fetch, 60_000)).toBe(0);
    expect(await saveAhead(AHEAD, fetch, 0)).toBe(0);
    invalidateAll();
    await tick();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await saveAhead(AHEAD, fetch, 60_000)).toBeGreaterThan(50_000);
    expect(fetch).toHaveBeenCalledTimes(1);
    await saveAhead(AHEAD, fetch, 0);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('never waits longer than asked when the device clock was set back', async () => {
    vi.spyOn(Date, 'now').mockReturnValueOnce(Date.now() + 86_400_000);
    await saveAhead(AHEAD, async () => 'semester', 60_000);
    vi.restoreAllMocks();
    invalidateAll();
    expect(await saveAhead(AHEAD, async () => 'semester', 60_000)).toBeLessThanOrEqual(60_000);
  });

  it('is asked for again when something changed while it was loading', async () => {
    const d = deferred<string>();
    const saving = saveAhead(AHEAD, () => d.promise, 60_000);
    invalidateAll();
    d.resolve('before the change');
    expect(await saving).toBe(60_000);
  });

  it('is dropped if the user signs out while it loads', async () => {
    const d = deferred<string>();
    const saving = saveAhead(AHEAD, () => d.promise, 0);
    await clearCache();
    await startCache('user-b');
    d.resolve('user A’s semester');
    await saving;
    expect(read(AHEAD).data).toBeUndefined();
    expect(device.rows.size).toBe(0);
  });

  it('keeps the last good copy when a fetch fails, and asks for nothing offline', async () => {
    await saveAhead(AHEAD, async () => 'semester', 0);
    invalidateAll();
    expect(await saveAhead(AHEAD, () => Promise.reject(new Error('boom')), 0)).toBe(0);
    expect(read(AHEAD).data).toBe('semester');
    await goOffline();
    const fetch = vi.fn(async () => 'x');
    await saveAhead(AHEAD, fetch, 0);
    expect(fetch).not.toHaveBeenCalled();
  });
});

/** The app closing and opening again: memory gone, the device storage kept. */
async function clearCacheMemoryOnly() {
  const kept = [...device.rows.values()];
  await clearCache();
  for (const row of kept) device.rows.set(row.key, row);
}
