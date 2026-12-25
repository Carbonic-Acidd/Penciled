import { useSyncExternalStore } from 'react';
import { idbAll, idbDelete, idbPut } from './idb';
import { isNetworkError } from './online';

/** A quick add typed with no connection, waiting on the device (IndexedDB) to be sent. */
export type Queued = { id: string; owner: string; text: string; typedAt: string; undone?: true };

let owner: string | null = null;
let queue: readonly Queued[] = [];
let shown: readonly Queued[] = [];
let flushing: Promise<void> | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
const RETRY_MS = 10_000;
const RETRY_MAX_MS = 600_000;
let failures = 0;
const typedBy = new Map<string, string>();
const listeners = new Set<() => void>();
function setQueue(next: readonly Queued[]) {
  queue = next;
  shown = next.filter((q) => !q.undone);
  listeners.forEach((l) => l());
}
const find = (id: string) => queue.find((q) => q.id === id);
const byTyped = (a: Queued, b: Queued) => a.typedAt.localeCompare(b.typedAt);

export const ownedBy = (all: readonly Queued[], userId: string): Queued[] => all.filter((q) => q.owner === userId).sort(byTyped);

async function stored(userId: string): Promise<Queued[]> {
  return ownedBy(await idbAll<Queued>('outbox'), userId);
}

/** Loads the signed-in user's waiting adds. */
export async function startOutbox(userId: string): Promise<void> {
  if (owner === userId) return;
  owner = userId;
  setQueue([]);
  const list = await stored(userId);
  if (owner !== userId) return;
  setQueue(list);
}

export function useOutbox(): readonly Queued[] {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => shown);
}

export const waiting = () => shown;

export function compose(text: string, typedAt = new Date(), id: string = crypto.randomUUID()): Queued {
  if (!owner) throw new Error('Not signed in');
  typedBy.set(id, owner);
  return { id, owner, text, typedAt: typedAt.toISOString() };
}

export const isMine = (q: Queued) => q.owner === owner;

export async function enqueue(add: string | Queued, typedAt?: Date): Promise<Queued> {
  const q = typeof add === 'string' ? compose(add, typedAt) : add;
  if (!typedBy.has(q.id)) return q;
  if (isMine(q)) setQueue([...queue, q]);
  await idbPut('outbox', q);
  return q;
}

/** Takes a waiting add out (its Undo, or once it's sent). */
export async function dequeue(id: string): Promise<void> {
  setQueue(queue.filter((q) => q.id !== id));
  await idbDelete('outbox', id);
}

export async function takeBack(id: string): Promise<void> {
  const q = find(id);
  if (!q) return;
  const undone: Queued = { ...q, undone: true };
  setQueue(queue.map((x) => (x === q ? undone : x)));
  await idbPut('outbox', undone);
}

/** Drops every waiting add, on the device too: sign-out. */
export async function clearOutbox(): Promise<void> {
  for (const [id, by] of typedBy) if (by === owner) typedBy.delete(id);
  const mine = [...queue, ...(owner ? await stored(owner) : [])];
  stopOutbox();
  await Promise.all(mine.map((q) => idbDelete('outbox', q.id)));
}

export function stopOutbox(): void {
  owner = null;
  setQueue([]);
}

/** Worth trying again later: never reached the server, the session needs refreshing, or the server is struggling. */
export function isRetryable(e: unknown): boolean {
  const status = (e as { status?: number } | null)?.status;
  return isNetworkError(e) || status === undefined || status === 401 || status === 408 || status === 429 || status >= 500;
}

/**
 * Sends the waiting adds in the order they were typed, one at a time. A sent one leaves the queue (`onSent`); one
 * the server refuses (it couldn't make sense of it) leaves with its error (`onFailed`); a retryable failure stops the
 * run and keeps the rest for next time. iOS has no Background Sync, so the app calls this when it starts, comes back
 * online or into view. Two open tabs take turns (Web Locks), so an add is never sent twice.
 */
export function flushOutbox<T>(send: (q: Queued) => Promise<T>, onSent: (q: Queued, result: T) => void, onFailed: (q: Queued, error: string) => void): Promise<void> {
  clearTimeout(retry);
  flushing ??= (async () => {
    const run = async () => {
      // Another tab may have sent some already.
      if (owner && typeof indexedDB !== 'undefined') {
        const userId = owner;
        const list = await stored(userId);
        if (owner === userId) {
          setQueue(list);
        }
      }
      const todo = queue.map((q) => q.id);
      for (const id of todo) {
        const q = find(id);
        if (!q) continue;
        const settle = async (tell: () => void) => {
          if (!q.undone && find(id)?.undone) return todo.push(id);
          await dequeue(id);
          if (!q.undone && isMine(q)) tell();
        };
        try {
          const result = await send(q);
          failures = 0;
          await settle(() => onSent(q, result));
        } catch (e) {
          if (isRetryable(e)) {
            if (!isNetworkError(e)) retry = setTimeout(() => void flushOutbox(send, onSent, onFailed), Math.min(RETRY_MS * 2 ** failures++, RETRY_MAX_MS));
            return;
          }
          await settle(() => onFailed(q, e instanceof Error ? e.message : String(e)));
        }
      }
    };
    try {
      const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
      await (locks ? locks.request('penciled-outbox', run) : run());
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}
