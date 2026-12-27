import { useSyncExternalStore } from 'react';
import { idbDelete, idbPut, idbRead } from './idb';
import { isNetworkError } from './online';

/** A quick add typed with no connection, waiting on the device (IndexedDB) to be sent. */
export type Queued = { id: string; owner: string; text: string; typedAt: string; undone?: true; tries?: number; error?: string; refused?: true; neverSent?: true };
export type WaitingChange = { kind: 'saved'; add: Queued } | { kind: 'sending' } | { kind: 'gone' } | { kind: 'failed' };

let owner: string | null = null;
let queue: readonly Queued[] = [];
let shown: readonly Queued[] = [];
let returned: readonly Queued[] = [];
let flushing: Promise<void> | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
const RETRY_MS = 10_000;
const RETRY_MAX_MS = 600_000;
let failures = 0;
const TRIES_BEFORE_ASIDE = 3;
const sending = new Set<string>();
let sendingAgain: string | undefined;
const typedBy = new Map<string, string>();
const sentBefore = new Set<string>();
const held = new Set<string>();
const listeners = new Set<() => void>();
function setQueue(next: readonly Queued[]) {
  queue = next;
  const typed = next.filter((q) => !q.undone && !sending.has(q.id));
  shown = typed.filter((q) => !q.refused);
  returned = typed.filter((q) => q.id !== sendingAgain && (q.refused || isStuck(q)));
  listeners.forEach((l) => l());
}
export const isStuck = (q: Queued) => (q.tries ?? 0) >= TRIES_BEFORE_ASIDE;
const find = (id: string) => queue.find((q) => q.id === id);
const byTyped = (a: Queued, b: Queued) => a.typedAt.localeCompare(b.typedAt);
const takenBackFirst = (a: Queued, b: Queued) => byTyped(a, b) || Number(!!b.undone) - Number(!!a.undone);

export const ownedBy = (all: readonly Queued[], userId: string): Queued[] => all.filter((q) => q.owner === userId).sort(takenBackFirst);

async function stored(userId: string): Promise<Queued[] | undefined> {
  const all = await idbRead<Queued>('outbox');
  return all && ownedBy(all, userId);
}

/** Loads the signed-in user's waiting adds. */
export async function startOutbox(userId: string): Promise<void> {
  if (owner === userId) return;
  owner = userId;
  setQueue([]);
  const list = await stored(userId);
  if (owner !== userId) return;
  setQueue(list ?? []);
}

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export function useOutbox(): readonly Queued[] {
  return useSyncExternalStore(subscribe, () => shown);
}

export const handedBack = () => returned;
export const useHandedBack = (): readonly Queued[] => useSyncExternalStore(subscribe, handedBack);

export const useSendingId = (): string | undefined => useSyncExternalStore(subscribe, () => sendingAgain);

export const waiting = () => shown;
export const notIn = () => queue.filter((q) => !q.undone && !sending.has(q.id));

export function compose(text: string, typedAt = new Date(), usedId?: string): Queued {
  if (!owner) throw new Error('Not signed in');
  const id = usedId ?? crypto.randomUUID();
  if (usedId) sentBefore.add(usedId);
  typedBy.set(id, owner);
  return { id, owner, text, typedAt: typedAt.toISOString() };
}

function markSent({ neverSent: _, ...q }: Queued): Queued {
  return q;
}

export const isMine = (q: Queued) => q.owner === owner;

export async function enqueue(add: string | Queued, typedAt?: Date): Promise<Queued> {
  const typed = typeof add === 'string' ? compose(add, typedAt) : add;
  const q: Queued = sentBefore.has(typed.id) ? typed : { ...typed, neverSent: true };
  if (!typedBy.has(q.id)) return q;
  if (isMine(q)) setQueue(find(q.id) ? [...queue] : [...queue, q]);
  await idbPut('outbox', q);
  return q;
}

const tabLocks = () => (typeof navigator !== 'undefined' ? navigator.locks : undefined);
const OUTBOX_LOCK = 'penciled-outbox';
const sendingLock = (id: string) => `penciled-sending:${id}`;

export async function sendNow<T>(q: Queued, send: (q: Queued) => Promise<T>): Promise<T> {
  sending.add(q.id);
  sentBefore.add(q.id);
  const run = async () => {
    await enqueue(q);
    try {
      const result = await send(q);
      await dequeue(q.id);
      return result;
    } catch (e) {
      if (!isNetworkError(e) && isMine(q)) await dequeue(q.id);
      throw e;
    }
  };
  try {
    const locks = tabLocks();
    return await (locks ? locks.request(sendingLock(q.id), run) : run());
  } finally {
    sending.delete(q.id);
  }
}

/** Takes a waiting add out (its Undo, or once it's sent). */
export async function dequeue(id: string): Promise<void> {
  setQueue(queue.filter((q) => q.id !== id));
  await idbDelete('outbox', id);
}

export function holdBack(id: string): boolean {
  if (sendingAgain === id || !shown.some((q) => q.id === id)) return false;
  held.add(id);
  return true;
}

export const letGo = (id: string) => void held.delete(id);

export const outboxIdle = (): Promise<void> => flushing ?? Promise.resolve();

let sendsNow = false;

async function inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
  const locks = tabLocks();
  if (!locks || sendsNow) return work();
  return locks.request(sendingLock(id), () => locks.request(OUTBOX_LOCK, work));
}

async function changeWaiting(id: string, save: (old: Queued, wentIn: boolean) => Promise<WaitingChange>): Promise<WaitingChange> {
  const wasHeld = held.has(id);
  if (!holdBack(id)) return { kind: sendingAgain === id ? 'sending' : 'gone' };
  try {
    return await inTurn(id, async () => {
      const onDevice = await idbRead<Queued>('outbox');
      const inMemory = find(id);
      if (!inMemory || inMemory.undone) return { kind: 'gone' };
      const old = onDevice ? onDevice.find((q) => q.id === id && !q.undone) : inMemory;
      return save(old ?? markSent(inMemory), !old);
    });
  } finally {
    if (!wasHeld) letGo(id);
  }
}

async function keep(...changed: Queued[]): Promise<boolean> {
  if (!(await idbPut('outbox', ...changed))) return false;
  const mine = changed.filter(isMine);
  setQueue([...queue.filter((q) => !mine.some((x) => x.id === q.id)), ...mine].sort(takenBackFirst));
  return true;
}

const asNew = (old: Queued, text = old.text): Queued => ({ ...compose(text, new Date(old.typedAt)), neverSent: true });

const takenBack = ({ refused: _, ...old }: Queued): Queued => ({ ...old, undone: true });

export function rewrite(id: string, text: string): Promise<WaitingChange> {
  return changeWaiting(id, async (old, wentIn) => {
    if (old.text === text) return wentIn ? { kind: 'gone' } : { kind: 'saved', add: old };
    const add: Queued = old.neverSent ? { ...old, text } : asNew(old, text);
    const isKept = await (old.neverSent ? keep(add) : keep(takenBack(old), add));
    return isKept ? { kind: 'saved', add } : { kind: 'failed' };
  });
}

export function removeWaiting(id: string): Promise<WaitingChange> {
  return changeWaiting(id, async (old, wentIn) => {
    if (!wentIn && !(await (old.neverSent ? idbDelete('outbox', id) : keep(takenBack(old))))) return { kind: 'failed' };
    if (wentIn || old.neverSent) setQueue(queue.filter((q) => q.id !== id));
    return wentIn ? { kind: 'gone' } : { kind: 'saved', add: old };
  });
}

export async function putBackWaiting(removed: Queued): Promise<Queued | undefined> {
  if (!isMine(removed)) return undefined;
  const back = removed.neverSent ? removed : asNew(removed);
  return (await keep(back)) ? back : undefined;
}

export async function takeBack(id: string): Promise<void> {
  const q = find(id);
  if (!q) return;
  const undone = takenBack(q);
  setQueue(queue.map((x) => (x === q ? undone : x)));
  if (sendingAgain === id) return void (await idbPut('outbox', undone));
  held.add(id);
  try {
    await inTurn(id, () => idbPut('outbox', undone));
  } finally {
    letGo(id);
  }
}

/** Drops every waiting add, on the device too: sign-out. */
export async function clearOutbox(): Promise<void> {
  for (const [id, by] of typedBy) if (by === owner) typedBy.delete(id);
  const mine = [...queue, ...((owner && (await stored(owner))) || [])];
  stopOutbox();
  await Promise.all(mine.map((q) => idbDelete('outbox', q.id)));
}

export function stopOutbox(): void {
  owner = null;
  held.clear();
  setQueue([]);
}

/** Worth trying again later: never reached the server, the session needs refreshing, or the server is struggling. */
export function isRetryable(e: unknown): boolean {
  const status = (e as { status?: number } | null)?.status;
  return isNetworkError(e) || status === undefined || status === 401 || status === 408 || status === 429 || status >= 500;
}

function isAboutTheAdd(e: unknown): boolean {
  const status = (e as { status?: number } | null)?.status;
  return status === undefined || (status >= 500 && status !== 503);
}

async function sendAgain<T>(q: Queued, send: (q: Queued) => Promise<T>): Promise<T> {
  sendingAgain = q.id;
  sentBefore.add(q.id);
  const sent = markSent(q);
  setQueue(queue.map((x) => (x.id === q.id ? markSent(x) : x)));
  try {
    if (q.neverSent) await idbPut('outbox', sent);
    return await send(sent);
  } finally {
    sendingAgain = undefined;
    setQueue(queue);
  }
}

async function change(id: string, changes: Partial<Queued>): Promise<Queued | undefined> {
  const onDevice = await idbRead<Queued>('outbox');
  const isSentElsewhere = onDevice && !onDevice.some((x) => x.id === id);
  const q = find(id);
  if (!q) return undefined;
  if (isSentElsewhere) {
    setQueue(queue.filter((x) => x !== q));
    return undefined;
  }
  const changed: Queued = { ...q, ...changes };
  setQueue(queue.map((x) => (x === q ? changed : x)));
  await idbPut('outbox', changed);
  return find(id) && isMine(changed) ? changed : undefined;
}

/**
 * Sends the waiting adds in the order they were typed, one at a time. A sent one leaves the queue (`onSent`); one
 * the server refuses (it couldn't make sense of it) is handed back with its error (`onFailed`); a retryable failure
 * stops the run and keeps the rest for next time, but one that keeps failing (`onStuck`) goes last from then on. iOS
 * has no Background Sync, so the app calls this when it starts, comes back online or into view. Two open tabs take
 * turns (Web Locks), so an add is never sent twice.
 */
export function flushOutbox<T>(
  send: (q: Queued) => Promise<T>,
  onSent: (q: Queued, result: T) => void,
  onFailed: (q: Queued, error: string) => void,
  onStuck: (q: Queued, error: string) => void = () => {},
): Promise<void> {
  clearTimeout(retry);
  flushing ??= (async () => {
    const run = async () => {
      // Another tab may have sent some already.
      if (owner && typeof indexedDB !== 'undefined') {
        const userId = owner;
        let before: readonly Queued[];
        let list: Queued[] | undefined;
        do {
          before = queue;
          list = await stored(userId);
        } while (owner === userId && queue !== before);
        if (owner === userId && list) {
          const beingChanged = queue.filter((q) => held.has(q.id));
          setQueue([...list.filter((q) => !held.has(q.id)), ...beingChanged].sort(takenBackFirst));
        }
      }
      const unsent = queue.filter((q) => !q.refused);
      const todo = [...unsent.filter((q) => !isStuck(q)), ...unsent.filter(isStuck)].map((q) => q.id);
      const locked = new Set((await tabLocks()?.query())?.held?.map((lock) => lock.name));
      let tryAgain = false;
      for (const id of todo) {
        const q = find(id);
        if (!q || held.has(id) || sending.has(id) || locked.has(sendingLock(id))) continue;
        const undoneMeanwhile = () => !q.undone && find(id)?.undone;
        try {
          const result = await sendAgain(q, send);
          failures = 0;
          if (undoneMeanwhile()) {
            todo.push(id);
            continue;
          }
          await dequeue(id);
          if (!q.undone && isMine(q)) onSent(q, result);
        } catch (e) {
          if (isNetworkError(e)) return;
          const error = e instanceof Error ? e.message : String(e);
          if (isRetryable(e)) {
            tryAgain = true;
            if (!isAboutTheAdd(e)) break;
            const tried = await change(id, { tries: (find(id)?.tries ?? 0) + 1, error });
            if (tried && !isStuck(tried)) break;
            if (tried && !tried.undone && !isStuck(q)) onStuck(tried, error);
            continue;
          }
          if (undoneMeanwhile()) {
            todo.push(id);
            continue;
          }
          const refused = q.undone ? undefined : await change(id, { refused: true, error });
          if (refused) onFailed(refused, error);
          else await dequeue(id);
        }
      }
      if (tryAgain) retry = setTimeout(() => void flushOutbox(send, onSent, onFailed, onStuck), Math.min(RETRY_MS * 2 ** failures++, RETRY_MAX_MS));
    };
    try {
      const locks = tabLocks();
      const runInTurn = async () => {
        sendsNow = true;
        try {
          await run();
        } finally {
          sendsNow = false;
        }
      };
      await (locks ? locks.request(OUTBOX_LOCK, runInTurn) : runInTurn());
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}
