import { useSyncExternalStore } from 'react';
import { idbAll, idbClear, idbDelete, idbFind, idbPut } from './idb';
import { isNetworkError } from './online';

/** A quick add typed with no connection, waiting on the device (IndexedDB) to be sent. */
export type Queued = { id: string; owner: string; text: string; typedAt: string; sentAt?: string; takeBack?: boolean };

export type TakeBack = 'done' | 'later';

let owner: string | null = null;
let queue: readonly Queued[] = [];
let flushing: Promise<void> | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const byTyped = (a: Queued, b: Queued) => a.typedAt.localeCompare(b.typedAt);

async function stored(userId: string): Promise<Queued[]> {
  return (await idbAll<Queued>('outbox')).filter((q) => q.owner === userId).sort(byTyped);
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

export const isWaiting = (q: Queued) => !q.takeBack;
export const waiting = () => queue;

/** Keeps a sentence to send later, with when it was typed (so "tomorrow" means the day after it was typed). */
export async function enqueue(text: string, { typedAt = new Date(), id = crypto.randomUUID(), sentAt }: { typedAt?: Date; id?: string; sentAt?: Date } = {}): Promise<Queued> {
  if (!owner) throw new Error('Not signed in');
  const q: Queued = { id, owner, text, typedAt: typedAt.toISOString(), ...(sentAt ? { sentAt: sentAt.toISOString() } : {}) };
  queue = [...queue, q];
  emit();
  await idbPut('outbox', q);
  return q;
}

/** Takes a waiting add out (its Undo, or once it's sent). */
export async function dequeue(id: string): Promise<void> {
  queue = queue.filter((q) => q.id !== id);
  emit();
  await idbDelete('outbox', id);
}

async function fresh(id: string): Promise<Queued | undefined> {
  const saved = await idbFind<Queued>('outbox', id);
  return saved === undefined ? queue.find((q) => q.id === id) : (saved ?? undefined);
}

async function save(q: Queued): Promise<void> {
  queue = queue.some((item) => item.id === q.id) ? queue.map((item) => (item.id === q.id ? q : item)) : [...queue, q].sort(byTyped);
  emit();
  await idbPut('outbox', q);
}

export async function cancel(id: string): Promise<'dropped' | 'taking-back'> {
  const q = await fresh(id);
  if (!q?.sentAt) {
    await dequeue(id);
    return 'dropped';
  }
  await save({ ...q, takeBack: true });
  return 'taking-back';
}

/** Drops every waiting add, on the device too: sign-out. */
export async function clearOutbox(): Promise<void> {
  owner = null;
  queue = [];
  emit();
  await idbClear('outbox');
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
export function flushOutbox<T>(
  send: (q: Queued) => Promise<T>,
  onSent: (q: Queued, result: T) => void,
  onFailed: (q: Queued, error: string) => void,
  takeBack: (q: Queued) => Promise<TakeBack> = async () => 'done',
): Promise<void> {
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
        const current = queue.find((item) => item.id === q.id);
        if (!current) continue;
        if (current.takeBack) {
          if ((await takeBack(current)) === 'done') await dequeue(current.id);
          continue;
        }
        try {
          const sending = current.sentAt ? current : { ...current, sentAt: new Date().toISOString() };
          if (sending !== current) await save(sending);
          const result = await send(sending);
          const after = await fresh(q.id);
          if (!after || after.takeBack) {
            const back = after ?? { ...sending, takeBack: true };
            if ((await takeBack(back)) === 'done') await dequeue(q.id);
            else if (!after) await save(back);
            continue;
          }
          await dequeue(q.id);
          onSent(q, result);
        } catch (e) {
          if (isRetryable(e)) return;
          await dequeue(q.id);
          onFailed(q, e instanceof Error ? e.message : String(e));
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
