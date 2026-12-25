import { useSyncExternalStore } from 'react';
import { idbAll, idbDelete, idbPut } from './idb';
import { isNetworkError } from './online';

/** A quick add typed with no connection, waiting on the device (IndexedDB) to be sent. */
export type Queued = { id: string; owner: string; text: string; typedAt: string };

let owner: string | null = null;
let queue: readonly Queued[] = [];
let flushing: Promise<void> | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
const RETRY_MS = 10_000;
const typedBy = new Map<string, string>();
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const byTyped = (a: Queued, b: Queued) => a.typedAt.localeCompare(b.typedAt);

export const ownedBy = (all: readonly Queued[], userId: string): Queued[] => all.filter((q) => q.owner === userId).sort(byTyped);

async function stored(userId: string): Promise<Queued[]> {
  return ownedBy(await idbAll<Queued>('outbox'), userId);
}

/** Loads the signed-in user's waiting adds. */
export async function startOutbox(userId: string): Promise<void> {
  if (owner === userId) return;
  owner = userId;
  queue = [];
  emit();
  const list = await stored(userId);
  if (owner !== userId) return;
  queue = list;
  emit();
}

export function useOutbox(): readonly Queued[] {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => queue);
}

export const waiting = () => queue;

export function compose(text: string, typedAt = new Date(), id: string = crypto.randomUUID()): Queued {
  if (!owner) throw new Error('Not signed in');
  typedBy.set(id, owner);
  return { id, owner, text, typedAt: typedAt.toISOString() };
}

export const isMine = (q: Queued) => q.owner === owner;

export async function enqueue(add: string | Queued, typedAt?: Date): Promise<Queued> {
  const q = typeof add === 'string' ? compose(add, typedAt) : add;
  if (!typedBy.has(q.id)) return q;
  if (isMine(q)) {
    queue = [...queue, q];
    emit();
  }
  await idbPut('outbox', q);
  return q;
}

/** Takes a waiting add out (its Undo, or once it's sent). */
export async function dequeue(id: string): Promise<void> {
  queue = queue.filter((q) => q.id !== id);
  emit();
  await idbDelete('outbox', id);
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
  queue = [];
  emit();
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
          queue = list;
          emit();
        }
      }
      for (const q of [...queue]) {
        if (!queue.includes(q)) continue; // undone meanwhile
        try {
          const result = await send(q);
          await dequeue(q.id);
          if (isMine(q)) onSent(q, result);
        } catch (e) {
          if (isRetryable(e)) {
            if (!isNetworkError(e)) retry = setTimeout(() => void flushOutbox(send, onSent, onFailed), RETRY_MS);
            return;
          }
          await dequeue(q.id);
          if (isMine(q)) onFailed(q, e instanceof Error ? e.message : String(e));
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
