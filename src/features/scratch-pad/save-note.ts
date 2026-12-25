import { useSyncExternalStore } from 'react';
import { updateProfile } from '../../lib/use-profile';

type Unsaved = { text: string };
let last: Promise<unknown> = Promise.resolve();
const newest = new Map<string, Promise<void>>();
const unsaved = new Map<string, Unsaved>();
const listeners = new Set<() => void>();

export function saveNote(scratch_pad: string, userId: string): Promise<void> {
  const settle = (note: Unsaved | null) => {
    if (newest.get(userId) !== next) return;
    if (note) unsaved.set(userId, note);
    else unsaved.delete(userId);
    listeners.forEach((l) => l());
  };
  const next: Promise<void> = last.catch(() => {}).then(() => updateProfile({ scratch_pad }, userId)).then(
    () => settle(null),
    (e: unknown) => {
      settle({ text: scratch_pad });
      throw e;
    },
  );
  last = next;
  newest.set(userId, next);
  return next;
}

export const unsavedNote = (userId: string) => unsaved.get(userId)?.text;

export function useUnsavedNote(userId: string): Unsaved | undefined {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), () => unsaved.get(userId));
}
