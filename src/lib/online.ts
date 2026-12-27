import { useSyncExternalStore } from 'react';

/** What a write says while there's no connection (forms, the item popup). */
export const OFFLINE_EDIT = 'You’re offline. Editing comes back when you are.';
export const OFFLINE_WAITING = 'You’re offline. This saves, and editing comes back, when you’re online.';

// Online or not, from three signals: navigator.onLine and its events (airplane mode, no network), and whether our
// own requests get through (an iPhone on Wi-Fi with no internet still says onLine). Every app request goes through
// trackedFetch (supabase-js, api()), so a failed one flips this to offline and any answer flips it back.
let online = typeof navigator === 'undefined' || navigator.onLine !== false;
const listeners = new Set<() => void>();
const backOnline = new Set<() => void>();
const PROBE_MS = 30_000;
let probeTimer: ReturnType<typeof setInterval> | undefined;

function set(next: boolean) {
  if (next === online) return;
  online = next;
  listeners.forEach((l) => l());
  if (next) {
    clearInterval(probeTimer);
    probeTimer = undefined;
    backOnline.forEach((l) => l());
  } else probeTimer ??= setInterval(() => void probe(), PROBE_MS);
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

/** Is the server reachable again? Checked every 30s while offline, and on the browser's online event or coming into view. */
async function probe() {
  try {
    await trackedFetch('/api/health', { cache: 'no-store' });
  } catch {
    // still offline
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('offline', () => set(false));
  window.addEventListener('online', () => void probe());
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && !online && void probe());
  if (!online) probeTimer = setInterval(() => void probe(), PROBE_MS);
}

export function useOnline(): boolean {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), isOnline);
}

/** Runs `callback` each time the connection comes back. Returns the unsubscribe. */
export function onBackOnline(callback: () => void): () => void {
  backOnline.add(callback);
  return () => void backOnline.delete(callback);
}
