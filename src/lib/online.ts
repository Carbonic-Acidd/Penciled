import { useSyncExternalStore } from 'react';

/** What a write says while there's no connection (forms, the item popup). */
export const OFFLINE_EDIT = 'You’re offline. Editing comes back when you are.';

let online = typeof navigator === 'undefined' || navigator.onLine !== false;
const listeners = new Set<() => void>();
const backOnline = new Set<() => void>();
const PROBE_FIRST_MS = 1000;
const PROBE_MAX_MS = 30_000;
let probeWait = PROBE_FIRST_MS;
let probeTimer: ReturnType<typeof setTimeout> | undefined;

function probeLater() {
  clearTimeout(probeTimer);
  probeTimer = setTimeout(() => void probe(), probeWait);
  probeWait = Math.min(probeWait * 2, PROBE_MAX_MS);
}

function probeSoon() {
  probeWait = PROBE_FIRST_MS;
  probeLater();
}

function set(next: boolean) {
  if (next === online) return;
  online = next;
  listeners.forEach((l) => l());
  if (next) {
    clearTimeout(probeTimer);
    backOnline.forEach((l) => l());
  } else probeSoon();
}

export const isOnline = () => online;

/** A fetch that never reached the server (offline, DNS, dropped connection): Chrome "Failed to fetch", Safari "Load failed". */
export const isNetworkError = (e: unknown) => e instanceof TypeError;

/** fetch, noting whether the server could be reached. Aborts and HTTP errors still count as reached. */
export const trackedFetch: typeof fetch = async (input, init) => {
  try {
    const res = await fetch(input, init);
    set(true);
    return res;
  } catch (e) {
    if (isNetworkError(e)) set(false);
    throw e;
  }
};

async function probe() {
  try {
    await trackedFetch('/api/health', { cache: 'no-store' });
  } catch {
    probeLater();
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => set(false));
  window.addEventListener('online', () => void probe());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && !online && void probe());
  if (!online) probeSoon();
}

export function useOnline(): boolean {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), isOnline);
}

/** Runs `callback` each time the connection comes back. Returns the unsubscribe. */
export function onBackOnline(callback: () => void): () => void {
  backOnline.add(callback);
  return () => void backOnline.delete(callback);
}
