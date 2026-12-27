import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { z } from 'zod';
import { caughtUp } from './cache';
import { notifyDataChanged } from './data-events';
import { idbAll, idbDelete, idbPut } from './idb';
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
export type ShownMark = { done: boolean; isWaiting: boolean };
type Entry = { mark: WaitingMark; isSaved: boolean };

const RETRY_MS = 10_000;
const RETRY_MAX_MS = 600_000;
const LOCK = 'penciled-marks';

let owner: string | null = null;
let entries: ReadonlyMap<string, Entry> = new Map();
let shown: ReadonlyMap<string, ShownMark> = new Map();
let refused: readonly WaitingMark[] = [];
let flushing: Promise<void> | null = null;
let retry: ReturnType<typeof setTimeout> | undefined;
let failures = 0;
const listeners = new Set<() => void>();
const writing = new Set<WaitingMark>();
const lastSave = new Map<string, Promise<unknown>>();

const tell = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

function setEntries(next: ReadonlyMap<string, Entry>) {
  entries = next;
  shown = new Map([...next].map(([key, e]) => [key, { done: e.mark.done, isWaiting: !e.isSaved }]));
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
export const refusedMarks = () => refused;
export const useRefusedMarks = () => useSyncExternalStore(subscribe, refusedMarks);
export const marksNotIn = () => [...entries.values()].filter((e) => !e.isSaved).length;
export const isStillShown = (key: string) => entries.has(key);

export function dismissRefused(): void {
  if (!refused.length) return;
  refused = [];
  tell();
}

async function stored(userId: string): Promise<WaitingMark[]> {
  return (await idbAll<unknown>('marks')).flatMap((m) => {
    const parsed = waitingMarkSchema.safeParse(m);
    return parsed.success && parsed.data.owner === userId ? [parsed.data] : [];
  });
}

export async function startMarks(userId: string): Promise<void> {
  if (owner === userId) return;
  stopMarks();
  owner = userId;
  const saved = await stored(userId);
  if (owner !== userId) return;
  setEntries(new Map([...saved.map((mark) => [mark.key, { mark, isSaved: false }] as const), ...entries]));
  tell();
}

export function stopMarks(): void {
  owner = null;
  clearTimeout(retry);
  failures = 0;
  refused = [];
  setEntries(new Map());
  tell();
}

export async function clearMarks(): Promise<void> {
  const was = owner;
  stopMarks();
  if (was) await Promise.all((await stored(was)).map((m) => idbDelete('marks', m.id)));
}

export function saveInOrder<T>(key: string, save: () => Promise<T>): Promise<T> {
  const saving = (lastSave.get(key) ?? Promise.resolve()).catch(() => {}).then(save);
  lastSave.set(key, saving);
  const forget = () => void (lastSave.get(key) === saving && lastSave.delete(key));
  saving.then(forget, forget);
  return saving;
}

export function composeMark(change: DoneChange, markedAt = new Date()): WaitingMark {
  if (!owner) throw new Error('Not signed in');
  return { ...change, id: `${owner}:${change.key}`, owner, markedAt: markedAt.toISOString() };
}

export async function waitToSave(mark: WaitingMark): Promise<void> {
  if (mark.owner !== owner) return;
  const newer = entries.get(mark.key);
  if (newer && newer.mark.markedAt > mark.markedAt) return;
  drawEntry(mark.key, { mark, isSaved: false });
  writing.add(mark);
  await idbPut('marks', mark);
  writing.delete(mark);
}

function nextUntried(tried: ReadonlySet<WaitingMark>): WaitingMark | undefined {
  return [...entries.values()]
    .filter((e) => !e.isSaved && !tried.has(e.mark))
    .map((e) => e.mark)
    .sort((a, b) => a.markedAt.localeCompare(b.markedAt))[0];
}

const isCurrent = (mark: WaitingMark) => entries.get(mark.key)?.mark.markedAt === mark.markedAt;

async function forgetStored(mark: WaitingMark): Promise<void> {
  const now = (await stored(mark.owner)).find((m) => m.id === mark.id);
  if (now && now.markedAt <= mark.markedAt) await idbDelete('marks', mark.id);
}

async function readFromDevice(userId: string): Promise<void> {
  const before = entries;
  const unwritten = new Set(writing);
  const saved = await stored(userId);
  if (owner !== userId) return;
  const kept = [...entries].filter(([key, e]) => e.isSaved || unwritten.has(e.mark) || before.get(key) !== e);
  setEntries(new Map([...saved.map((mark) => [mark.key, { mark, isSaved: false }] as const), ...kept]));
  tell();
}

function finish(mark: WaitingMark, sent: 'saved' | 'refused') {
  if (!isCurrent(mark)) return;
  if (sent === 'refused') {
    refused = [...refused, mark];
    drawEntry(mark.key, null);
    return;
  }
  const entry: Entry = { mark, isSaved: true };
  setEntry(mark.key, entry);
  tell();
  notifyDataChanged();
  void caughtUp().then(() => {
    if (entries.get(mark.key) === entry) drawEntry(mark.key, null);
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
    for (let mark = nextUntried(tried); mark; mark = nextUntried(tried)) {
      const sending = mark;
      tried.add(sending);
      const sent = await saveInOrder(sending.key, async () => (isCurrent(sending) ? send(sending) : 'replaced'));
      if (owner !== userId) return;
      if (sent === 'replaced') continue;
      if (sent === 'unreachable') return;
      if (sent === 'later') {
        tryAgain = true;
        continue;
      }
      failures = 0;
      await forgetStored(sending);
      finish(sending, sent);
    }
    if (tryAgain && owner === userId) retry = setTimeout(() => void flushMarks(send), Math.min(RETRY_MS * 2 ** failures++, RETRY_MAX_MS));
  };
  flushing ??= (async () => {
    try {
      const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
      await (locks ? locks.request(LOCK, run) : run());
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}
