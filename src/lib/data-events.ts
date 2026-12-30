import { useEffect, useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

// Features don't import each other; when one changes calendar data it announces it here.
const EVENT = 'penciled:data-changed';

export function notifyDataChanged(): void {
  window.dispatchEvent(new Event(EVENT));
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
export const setItemHidden = (id: string, isHidden: boolean): void => setItemsHidden([id], isHidden);

export function setItemsHidden(ids: string[], isHidden: boolean): void {
  if (ids.every((id) => hidden.has(id) === isHidden)) return;
  const next = new Set(hidden);
  for (const id of ids) {
    if (isHidden) next.add(id);
    else next.delete(id);
  }
  hidden = next;
  flushSync(() => listeners.forEach((l) => l()));
}

export function useHiddenItems(): ReadonlySet<string> {
  return useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => hidden,
  );
}
