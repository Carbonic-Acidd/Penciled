import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { caughtUp } from '../../lib/cache';
import { notifyDataChanged } from '../../lib/data-events';
import { settle } from '../../lib/settle';

let marks: ReadonlyMap<string, boolean> = new Map();
const listeners = new Set<() => void>();
const lastSave = new Map<string, Promise<void>>();

export const doneMarks = () => marks;

export function useDoneMarks(): ReadonlyMap<string, boolean> {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), doneMarks);
}

function setMark(key: string, done: boolean | null): void {
  const next = new Map(marks);
  if (done === null) next.delete(key);
  else next.set(key, done);
  marks = next;
  flushSync(() => listeners.forEach((l) => l()));
}

export async function markDone(key: string, done: boolean, save: () => Promise<void>): Promise<void> {
  const saving = (lastSave.get(key) ?? Promise.resolve()).catch(() => {}).then(save);
  lastSave.set(key, saving);
  const unmark = () => {
    if (lastSave.get(key) !== saving) return;
    lastSave.delete(key);
    settle(() => setMark(key, null));
  };
  settle(() => setMark(key, done));
  try {
    await saving;
  } catch (e) {
    unmark();
    throw e;
  }
  notifyDataChanged();
  void caughtUp().then(unmark);
}
