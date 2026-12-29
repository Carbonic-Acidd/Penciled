import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { z } from 'zod';
import { caughtUp } from './cache';
import { notifyDataChanged } from './data-events';
import { idbDelete, idbDeleteIf, idbPut, idbRead } from './idb';
import { settle } from './settle';

const targetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('meeting'), classId: z.string(), date: z.string(), time: z.string() }),
  z.object({ kind: z.literal('weekly'), eventId: z.string(), date: z.string() }),
  z.object({ kind: z.literal('event'), eventId: z.string() }),
  z.object({ kind: z.literal('coursework'), courseworkId: z.string() }),
]);
const waitingMarkSchema = z.object({
  id: z.string(),
  owner: z.string(),
  key: z.string(),
  title: z.string(),
  target: targetSchema,
  done: z.boolean(),
  markedAt: z.string(),
});

export type DoneTarget = z.infer<typeof targetSchema>;
export type WaitingMark = z.infer<typeof waitingMarkSchema>;
export type DoneChange = Pick<WaitingMark, 'key' | 'title' | 'target' | 'done'>;
export type Sent = 'saved' | 'unreachable' | 'later' | 'refused';
type ShownMark = { done: boolean };
type Entry = { mark: WaitingMark; isSaved: boolean };

const RETRY_MS = 10_000;
const RETRY_MAX_MS = 600_000;
const LOCK = 'penciled-marks';
const SENDING_LOCK = 'penciled-mark:';
const THIS_TAB = `${SENDING_LOCK}${crypto.randomUUID()}:`;

let owner: string | null = null;
let entries: ReadonlyMap<string, Entry> = new Map();
let shown: ReadonlyMap<string, ShownMark> = new Map();
let refused: readonly WaitingMark[] = [];
let flushing: Promise<void> | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let failures = 0;
const listeners = new Set<() => void>();
const onDevice = new WeakSet<WaitingMark>();
const sendingNow = new Set<string>();
const lastMarkedAt = new Map<string, string>();
const lastSave = new Map<string, Promise<unknown>>();

const tell = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

function setEntries(next: ReadonlyMap<string, Entry>) {
  entries = next;
  shown = new Map([...next].map(([key, e]) => [key, { done: e.mark.done }]));
}

function setEntry(key: string, entry: Entry | null) {
  const next = new Map(entries);
  if (entry) next.set(key, entry);
  else next.delete(key);
  setEntries(next);
}

const drawEntry = (key: string, entry: Entry | null) => {
  setEntry(key, entry);
  settle(() => flushSync(tell), document.querySelector<HTMLElement>('.agenda'));
};

export const waitingMarks = () => shown;
export const useWaitingMarks = () => useSyncExternalStore(subscribe, waitingMarks);
export const onRefused = subscribe;
export const refusedMarks = () => refused;
export const useRefusedMarks = () => useSyncExternalStore(subscribe, refusedMarks);
export const marksNotIn = () => [...entries.values()].filter((e) => !e.isSaved).length;
export const isStillShown = (key: string) => entries.has(key);

export function dismissRefused(): void {
  if (!refused.length) return;
  refused = [];
  tell();
}

async function stored(userId: string): Promise<WaitingMark[] | undefined> {
  return (await idbRead<unknown>('marks'))?.flatMap((m) => {
    const parsed = waitingMarkSchema.safeParse(m);
    return parsed.success && parsed.data.owner === userId ? [parsed.data] : [];
  });
}

export async function startMarks(userId: string): Promise<void> {
  if (owner === userId) return;
  stopMarks();
  owner = userId;
  await readFromDevice(userId);
}

export function stopMarks(): void {
  owner = null;
  clearTimeout(retry);
  failures = 0;
  refused = [];
  lastMarkedAt.clear();
  setEntries(new Map());
  tell();
}

export async function clearMarks(): Promise<void> {
  const was = owner;
  const known = [...entries.values()].map((e) => e.mark);
  stopMarks();
  if (was) await Promise.all([...known, ...(await stored(was)) ?? []].map((m) => idbDelete('marks', m.id)));
}

export function saveInOrder<T>(key: string, save: () => Promise<T>): Promise<T> {
  const saving = (lastSave.get(key) ?? Promise.resolve()).catch(() => {}).then(save);
  lastSave.set(key, saving);
  const forget = () => void (lastSave.get(key) === saving && lastSave.delete(key));
  saving.then(forget, forget);
  return saving;
}

export function composeMark(change: DoneChange, now = new Date()): WaitingMark {
  if (!owner) throw new Error('Not signed in');
  const id = `${owner}:${change.key}`;
  const before = lastMarkedAt.get(id);
  const markedAt = new Date(before ? Math.max(now.getTime(), Date.parse(before) + 1) : now).toISOString();
  lastMarkedAt.set(id, markedAt);
  return { ...change, id, owner, markedAt };
}

const versionOf = (mark: WaitingMark) => `${mark.id}@${mark.markedAt}`;
const isReplaced = (mark: WaitingMark) => mark.owner !== owner || mark.markedAt < (lastMarkedAt.get(mark.id) ?? '');

async function keepOnDevice(mark: WaitingMark): Promise<void> {
  if (isReplaced(mark)) return;
  if ((await idbPut('marks', mark)) !== undefined) onDevice.add(mark);
}

const tabLocks = () => (typeof navigator === 'undefined' ? undefined : navigator.locks);

export function keepWhileSending(mark: WaitingMark): { kept: Promise<void>; letGo: () => void } {
  let unlock = () => {};
  const unlocked = new Promise<void>((resolve) => (unlock = resolve));
  const locked = new Promise<void>((resolve) => {
    const locks = tabLocks();
    if (locks) void locks.request(`${THIS_TAB}${versionOf(mark)}`, () => (resolve(), unlocked));
    else resolve();
  });
  sendingNow.add(versionOf(mark));
  return {
    kept: locked.then(() => keepOnDevice(mark)),
    letGo: () => {
      sendingNow.delete(versionOf(mark));
      unlock();
    },
  };
}

export async function waitToSave(mark: WaitingMark): Promise<void> {
  if (isReplaced(mark)) return;
  await keepOnDevice(mark);
  if (!isReplaced(mark)) drawEntry(mark.key, { mark, isSaved: false });
}

export function showOverOlder(mark: WaitingMark): void {
  if (entries.has(mark.key)) drawEntry(mark.key, { mark, isSaved: false });
}

function nextUntried(tried: ReadonlySet<WaitingMark>): WaitingMark | undefined {
  return [...entries.values()]
    .filter((e) => !e.isSaved && !tried.has(e.mark))
    .map((e) => e.mark)
    .sort((a, b) => a.markedAt.localeCompare(b.markedAt))[0];
}

const isCurrent = (mark: WaitingMark) => entries.get(mark.key)?.mark.markedAt === mark.markedAt;

export const forgetStored = (mark: WaitingMark) => idbDeleteIf('marks', mark.id, (value) => {
  const now = waitingMarkSchema.safeParse(value);
  return now.success && now.data.markedAt <= mark.markedAt;
});

async function sentByAnotherTab(): Promise<(mark: WaitingMark) => boolean> {
  const held = (await tabLocks()?.query())?.held?.flatMap(({ name }) => (name?.startsWith(SENDING_LOCK) && !name.startsWith(THIS_TAB) ? [name] : [])) ?? [];
  return (mark) => held.some((name) => name.includes(`:${mark.id}@`));
}

async function readFromDevice(userId: string): Promise<void> {
  const before = entries;
  const isElsewhere = await sentByAnotherTab();
  const saved = await stored(userId);
  if (owner !== userId || !saved) return;
  const kept = [...entries].filter(([key, e]) => e.isSaved || !onDevice.has(e.mark) || before.get(key) !== e);
  const read = saved.filter((mark) => !isElsewhere(mark) && !sendingNow.has(versionOf(mark)));
  for (const mark of read) {
    onDevice.add(mark);
    if (mark.markedAt > (lastMarkedAt.get(mark.id) ?? '')) lastMarkedAt.set(mark.id, mark.markedAt);
  }
  setEntries(new Map([...read.map((mark) => [mark.key, { mark, isSaved: false }] as const), ...kept]));
  tell();
}

function showSaved(mark: WaitingMark): Entry | undefined {
  if (!isCurrent(mark)) return;
  const entry: Entry = { mark, isSaved: true };
  setEntry(mark.key, entry);
  return entry;
}

function finish(saved: readonly Entry[], nowRefused: readonly WaitingMark[]) {
  if (nowRefused.length) {
    refused = [...refused, ...nowRefused];
    tell();
  }
  if (!saved.length) return;
  notifyDataChanged();
  void caughtUp().then(() => {
    for (const entry of saved) if (entries.get(entry.mark.key) === entry) drawEntry(entry.mark.key, null);
  });
}

export function flushMarks(send: (mark: WaitingMark) => Promise<Sent>): Promise<void> {
  clearTimeout(retry);
  const run = async () => {
    const userId = owner;
    if (!userId) return;
    await readFromDevice(userId);
    let tryAgain = false;
    const tried = new Set<WaitingMark>();
    const saved: Entry[] = [];
    const nowRefused: WaitingMark[] = [];
    for (let mark = nextUntried(tried); mark; mark = nextUntried(tried)) {
      const sending = mark;
      tried.add(sending);
      const sent = await saveInOrder(sending.key, async () => (isCurrent(sending) ? send(sending) : 'replaced'));
      if (owner !== userId) return;
      if (sent === 'replaced') continue;
      if (sent === 'unreachable') break;
      if (sent === 'later') {
        tryAgain = true;
        continue;
      }
      failures = 0;
      await forgetStored(sending);
      if (sent === 'refused') {
        if (!isCurrent(sending)) continue;
        nowRefused.push(sending);
        drawEntry(sending.key, null);
        continue;
      }
      const entry = showSaved(sending);
      if (entry) saved.push(entry);
    }
    if (owner !== userId) return;
    finish(saved, nowRefused);
    if (tryAgain) retry = setTimeout(() => void flushMarks(send), Math.min(RETRY_MS * 2 ** failures++, RETRY_MAX_MS));
  };
  flushing ??= (async () => {
    try {
      const locks = tabLocks();
      await (locks ? locks.request(LOCK, run) : run());
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}
