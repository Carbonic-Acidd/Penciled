import { useEffect, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import type { Deletion } from '../../shared/delete-undo';

// Features don't import each other; when one changes calendar data it announces it here.
const EVENT = 'penciled:data-changed';

let holding: Promise<unknown> | undefined;

export function notifyDataChanged(): void {
  if (holding) return;
  window.dispatchEvent(new Event(EVENT));
}

export async function holdDataChanges(until: Promise<unknown>): Promise<void> {
  holding = until;
  try {
    await until;
  } finally {
    if (holding === until) {
      holding = undefined;
      notifyDataChanged();
    }
  }
}

/** Outside React (the shared cache): runs `callback` on every announced change. */
export function onDataChanged(callback: () => void): () => void {
  window.addEventListener(EVENT, callback);
  return () => window.removeEventListener(EVENT, callback);
}

export function useDataChanged(callback: () => void): void {
  useEffect(() => onDataChanged(callback), [callback]);
}

// Items taken off the screen before the server has deleted them (an erased quick add), so the page changes at once
// instead of after a round trip. The calendar and Due soon leave these ids out; unhide one if its delete fails.
let hidden: ReadonlySet<string> = new Set();
const listeners = new Set<() => void>();

/** Hides (or brings back) an item everywhere at once; the DOM has changed by the time this returns. */
export function setItemHidden(id: string, isHidden: boolean): void {
  if (hidden.has(id) === isHidden) return;
  const next = new Set(hidden);
  if (isHidden) next.add(id);
  else next.delete(id);
  hidden = next;
  flushSync(() => listeners.forEach((l) => l()));
}

export function useHiddenItems(): ReadonlySet<string> {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => hidden,
  );
}

let onDeleted: ((deletion: Deletion) => void) | undefined;

export const offerUndo = (deletion: Deletion) => onDeleted?.(deletion);

export function useDeletions(callback: (deletion: Deletion) => void): void {
  useEffect(() => {
    onDeleted = callback;
    return () => void (onDeleted = undefined);
  }, [callback]);
}
