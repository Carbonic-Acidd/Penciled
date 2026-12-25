import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { caughtUp } from '../../lib/cache';
import { notifyDataChanged } from '../../lib/data-events';
import { settle } from '../../lib/settle';

type Mark = { done: boolean };

let marks: ReadonlyMap<string, Mark> = new Map();
const listeners = new Set<() => void>();
const lastSave = new Map<string, Promise<void>>();

export const doneMarks = () => marks;

export function useDoneMarks(): ReadonlyMap<string, Mark> {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), doneMarks);
}

function setMark(key: string, mark: Mark | null): void {
  const next = new Map(marks);
  if (mark) next.set(key, mark);
  else next.delete(key);
  marks = next;
  settle(() => flushSync(() => listeners.forEach((l) => l())), document.querySelector<HTMLElement>('.agenda'));
}

export function saveInOrder(key: string, save: () => Promise<void>): Promise<void> {
  const saving = (lastSave.get(key) ?? Promise.resolve()).catch(() => {}).then(save);
  lastSave.set(key, saving);
  const forget = () => void (lastSave.get(key) === saving && lastSave.delete(key));
  saving.then(forget, forget);
  return saving;
}

export function remark(key: string, old: Mark | undefined, done: boolean): void {
  if (!old || marks.get(key) !== old) return;
  const mark = { done };
  setMark(key, mark);
  void caughtUp().then(() => unmark(key, mark));
}

function unmark(key: string, mark: Mark): void {
  if (marks.get(key) === mark) setMark(key, null);
}

export async function markDone(key: string, done: boolean, save: () => Promise<void>): Promise<void> {
  const mark = { done };
  setMark(key, mark);
  try {
    await saveInOrder(key, save);
  } catch (e) {
    unmark(key, mark);
    throw e;
  }
  notifyDataChanged();
  void caughtUp().then(() => unmark(key, mark));
}
