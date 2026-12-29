import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { onDataChanged } from './data-events';
import { idbAll, idbClear, idbDelete, idbPut } from './idb';
import { isOnline } from './online';

/**
 * One shared copy of what each screen loaded, so going back to a screen draws at once and refreshes quietly behind it.
 * - A screen asks for its data by key (`useCached('semesters', fetch)`). Cached data shows at once; it's fetched again
 *   only when it's stale: a change was announced since (notifyDataChanged, which Realtime and coming back into view
 *   also fire), or it's older than FRESH_MS.
 * - Keys given `keep` are also saved on the device (IndexedDB) for the signed-in user, so they show offline. `keep` is
 *   how many keys of the same group (the part before the first ":") stay saved: `calendar:…` keeps the last 3 ranges.
 */

export type Saved = { key: string; owner: string; data: unknown; at: number; usedAt: number };
/** Where saved keys live: IndexedDB in the app, a Map in tests. */
export type CacheStorage = {
  all(): Promise<Saved[]>;
  put(entry: Saved): Promise<unknown>;
  remove(key: string): Promise<unknown>;
  clear(): Promise<unknown>;
};

const idbStorage: CacheStorage = {
  all: () => idbAll<Saved>('entries'),
  put: (e) => idbPut('entries', e),
  remove: (key) => idbDelete('entries', key),
  clear: () => idbClear('entries'),
};
let storage: CacheStorage = idbStorage;
export const setCacheStorage = (s: CacheStorage) => void (storage = s);

export type Snapshot<T> = { data: T | undefined; error: string | null; at: number };
const EMPTY: Snapshot<never> = { data: undefined, error: null, at: 0 };

/** Data fetched less than this long ago is shown without asking again (Realtime and coming into view cover changes). */
export const FRESH_MS = 5 * 60_000;
/** Shown by a screen that was never saved on this device, opened offline. */
export const NOT_SAVED = 'You’re offline, and this page isn’t saved on this device yet.';

type Entry = {
  snap: Snapshot<unknown>;
  json: string | undefined;
  fetchedAt: number;
  stale: boolean;
  /** Bumped by every invalidation: a fetch that started before it can't overwrite newer data. */
  gen: number;
  inflight?: { gen: number; promise: Promise<void> };
  keep?: number;
  usedAt: number;
  saved: boolean;
};

const entries = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
/** Keys on screen, with how many screens show each. */
const fetchers = new Map<string, { fetch: () => Promise<unknown>; count: number }>();
let owner: string | null = null;
let started: Promise<void> | null = null;

const groupOf = (key: string) => key.split(':')[0];
/** supabase-js errors are plain objects with a message, not Errors. */
const messageOf = (err: unknown) => (err && typeof err === 'object' && 'message' in err ? String(err.message) : String(err));
/** Keys of one group kept in memory: calendar ranges pile up as you page through months. Ones on screen always stay. */
const MEMORY_PER_GROUP = 24;
const emit = (key: string) => listeners.get(key)?.forEach((l) => l());
const emitAll = () => listeners.forEach((set) => set.forEach((l) => l()));

function entry(key: string): Entry {
  let e = entries.get(key);
  if (!e) entries.set(key, (e = { snap: EMPTY, json: undefined, fetchedAt: 0, stale: true, gen: 0, usedAt: 0, saved: false }));
  return e;
}

/**
 * Loads the user's saved copy from the device. Call once a session is known, before screens read the cache.
 * Another user's saved copy is never shown: it's deleted.
 */
export function startCache(userId: string): Promise<void> {
  if (owner === userId && started) return started;
  if (owner !== userId) forget();
  owner = userId;
  started = (async () => {
    const saved = await storage.all();
    if (owner !== userId) return;
    for (const s of saved) {
      if (s.owner !== userId) void storage.remove(s.key);
      else if (!entries.get(s.key)?.json) {
        Object.assign(entry(s.key), { snap: { data: s.data, error: null, at: s.at }, json: JSON.stringify(s.data), stale: true, usedAt: s.usedAt, saved: true });
      }
    }
    emitAll();
    // Anything already on screen (its fetch was dropped with the old user's cache) is fetched for this user.
    for (const key of fetchers.keys()) void revalidate(key);
  })();
  return started;
}

/** Forgets everything, on the device too: sign-out. */
export async function clearCache(): Promise<void> {
  forget();
  owner = null;
  started = null;
  await storage.clear();
}

function forget() {
  for (const e of entries.values()) e.gen++;
  entries.clear();
  emitAll();
}

function save(key: string, e: Entry) {
  if (!owner || !(e.keep || e.saved)) return;
  e.saved = true;
  void storage.put({ key, owner, data: e.snap.data, at: e.snap.at, usedAt: e.usedAt });
  if (!e.keep) return;
  const group = groupOf(key);
  const same = [...entries].filter(([k, x]) => x.saved && groupOf(k) === group).sort((a, b) => b[1].usedAt - a[1].usedAt);
  for (const [k, x] of same.slice(e.keep)) {
    x.saved = false;
    x.keep = undefined;
    void storage.remove(k);
  }
}

function trim(group: string) {
  const off = [...entries].filter(([k]) => groupOf(k) === group && !fetchers.has(k)).sort((a, b) => b[1].usedAt - a[1].usedAt);
  for (const [k, x] of off.slice(MEMORY_PER_GROUP - 1)) {
    x.gen++;
    entries.delete(k); // still on the device if saved
  }
}

/** Fetches a key on screen again; concurrent calls share one fetch. Keys not on screen are only marked stale. */
export function revalidate(key: string): Promise<void> {
  const f = fetchers.get(key);
  const e = entry(key);
  if (!f) {
    e.stale = true;
    return Promise.resolve();
  }
  if (e.inflight?.gen === e.gen) return e.inflight.promise;
  const gen = e.gen;
  const current = () => entries.get(key) === e && e.gen === gen;
  // Known to be offline with nothing saved: say so now (supabase-js retries a failed request for several seconds).
  if (!isOnline() && e.json === undefined && e.snap.error !== NOT_SAVED) {
    e.snap = { ...e.snap, error: NOT_SAVED };
    emit(key);
  }
  const promise = (async () => {
    try {
      const data = await f.fetch();
      if (!current()) return;
      const json = JSON.stringify(data);
      const changed = json !== e.json;
      e.stale = false;
      e.fetchedAt = Date.now();
      if (changed || e.snap.error) {
        e.json = json;
        e.snap = { data: changed ? data : e.snap.data, error: null, at: e.fetchedAt };
        emit(key);
        if (changed) save(key, e);
      }
    } catch (err) {
      if (!current()) return;
      if (isOnline() && (err as { gone?: boolean } | null)?.gone) {
        // It's been deleted (a class or semester opened from Back or an old link): forget the copy, show the error.
        e.json = undefined;
        e.snap = { data: undefined, error: messageOf(err), at: Date.now() };
        if (e.saved) {
          e.saved = false;
          void storage.remove(key);
        }
        return emit(key);
      }
      // Offline: keep showing the saved copy (it stays stale, so it's fetched again next time it's needed).
      const error = !isOnline() ? (e.json === undefined ? NOT_SAVED : null) : messageOf(err);
      if (error !== e.snap.error) {
        e.snap = { ...e.snap, error };
        emit(key);
      }
    } finally {
      if (e.inflight?.gen === gen) e.inflight = undefined;
      tellCaughtUp();
    }
  })();
  e.inflight = { gen, promise };
  return promise;
}

export function refetch(key: string): Promise<void> {
  const e = entry(key);
  e.stale = true;
  e.gen++;
  return revalidate(key);
}

/** Marks every key stale; the ones on screen are fetched again now. */
export function invalidateAll(): void {
  for (const e of entries.values()) {
    e.stale = true;
    e.gen++;
  }
  for (const key of fetchers.keys()) void revalidate(key);
}

const waiting = new Set<() => void>();
function tellCaughtUp() {
  if ([...fetchers.keys()].some((key) => entry(key).stale)) return;
  for (const resolve of waiting) resolve();
  waiting.clear();
}
export const caughtUp = () => new Promise<void>((resolve) => {
  waiting.add(resolve);
  tellCaughtUp();
});

export async function settled(): Promise<void> {
  for (;;) {
    const busy = [...fetchers.keys()].map(entry).flatMap((e) => (e.inflight?.gen === e.gen ? [e.inflight.promise] : []));
    if (!busy.length) return;
    await Promise.all(busy);
  }
}

/** Puts a key on screen: draws from the cache and fetches if stale. Returns the matching "off screen". */
export function watch(key: string, fetch: () => Promise<unknown>, { keep }: { keep?: number } = {}): () => void {
  const f = fetchers.get(key);
  if (f) f.count++;
  else fetchers.set(key, { fetch, count: 1 });
  const e = entry(key);
  e.usedAt = Date.now();
  if (keep) {
    e.keep = keep;
    if (e.json !== undefined && !e.saved) save(key, e);
  }
  trim(groupOf(key));
  if (e.stale || Date.now() - e.fetchedAt > FRESH_MS) void revalidate(key);
  return () => {
    const f = fetchers.get(key);
    if (f && --f.count <= 0) fetchers.delete(key);
  };
}

export function subscribe(key: string, listener: () => void): () => void {
  let set = listeners.get(key);
  if (!set) listeners.set(key, (set = new Set()));
  set.add(listener);
  return () => {
    set.delete(listener);
    if (!set.size && listeners.get(key) === set) listeners.delete(key);
  };
}

export const read = <T,>(key: string): Snapshot<T> => (entries.get(key)?.snap ?? EMPTY) as Snapshot<T>;

export function findCached<T>(match: (key: string) => boolean): { key: string; data: T } | undefined {
  let best: { key: string; entry: Entry } | undefined;
  for (const [key, entry] of entries) if (entry.json !== undefined && match(key) && (!best || entry.snap.at > best.entry.snap.at)) best = { key, entry };
  return best && { key: best.key, data: best.entry.snap.data as T };
}

export async function saveAhead(key: string, fetch: () => Promise<unknown>, freshMs: number): Promise<number> {
  if (!owner || !isOnline()) return 0;
  const e = entry(key);
  const startedAt = Date.now();
  if (e.json !== undefined) {
    if (!e.stale) return 0;
    const age = Math.max(0, startedAt - e.snap.at);
    if (age < freshMs) return freshMs - age;
  }
  const { gen } = e;
  try {
    const data = await fetch();
    if (entries.get(key) !== e) return 0;
    Object.assign(e, { snap: { data, error: null, at: startedAt }, json: JSON.stringify(data), stale: e.gen !== gen, fetchedAt: startedAt, usedAt: startedAt, keep: 1 });
    emit(key);
    save(key, e);
    return e.stale ? freshMs : 0;
  } catch {
    return freshMs;
  }
}

/** A fetcher's error for a row that no longer exists: the cached copy is dropped rather than shown. */
export const goneError = (message: string) => Object.assign(new Error(message), { gone: true });

/** Changes a key's data at once (an optimistic edit); a fetch already on its way can't overwrite it. */
export function setCached<T>(key: string, update: (old: T | undefined) => T): void {
  const e = entry(key);
  const data = update(e.snap.data as T | undefined);
  e.gen++;
  e.json = JSON.stringify(data);
  e.fetchedAt = Date.now();
  e.stale = false;
  e.snap = { data, error: null, at: e.fetchedAt };
  emit(key);
  save(key, e);
}

/**
 * A screen's data by key; `null` while it can't be asked for yet (no timezone). The fetcher must throw on failure,
 * so a failed request never replaces good data with an empty list.
 */
export function useCached<T>(key: string | null, fetch: () => Promise<T>, options: { keep?: number } = {}) {
  const latest = useRef(fetch);
  useEffect(() => {
    latest.current = fetch;
  });
  const sub = useCallback((l: () => void) => (key ? subscribe(key, l) : () => {}), [key]);
  const snap = useSyncExternalStore(sub, () => (key ? read<T>(key) : EMPTY));
  const { keep } = options;
  useEffect(() => (key ? watch(key, () => latest.current(), { keep }) : undefined), [key, keep]);
  const reload = useCallback(() => (key ? refetch(key) : Promise.resolve()), [key]);
  return { data: snap.data, error: snap.error, reload };
}

if (typeof window !== 'undefined') onDataChanged(invalidateAll);
