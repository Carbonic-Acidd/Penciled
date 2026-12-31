import { useSyncExternalStore } from 'react';
import { caughtUp } from '../../lib/cache';
import { notifyDataChanged } from '../../lib/data-events';
import type { CalendarData, CalendarItem } from './build-items';
import { placeItem, type Shown } from './move-day';

type Placements = ReadonlyMap<string, { item: CalendarItem; to: Shown }>;

let placements: Placements = new Map();
const listeners = new Set<() => void>();

function change(update: (next: Map<string, { item: CalendarItem; to: Shown }>) => void): void {
  const next = new Map(placements);
  update(next);
  placements = next;
  listeners.forEach((l) => l());
}

export const currentPlacements = () => placements;

export function usePlacements(): Placements {
  return useSyncExternalStore((l) => (listeners.add(l), () => void listeners.delete(l)), currentPlacements);
}

export const withPlacements = (data: CalendarData, over: Placements): CalendarData => [...over.values()].reduce((shown, { item, to }) => placeItem(shown, item, to), data);

function show(item: CalendarItem, to: Shown) {
  const before = placements.get(item.itemId)?.to;
  const placement = { item, to: { start: to.start ?? before?.start, minutes: to.minutes === undefined ? before?.minutes : to.minutes, edited: to.edited } };
  change((next) => next.set(item.itemId, placement));
  return placement;
}

export async function placeWhileSaving(item: CalendarItem, to: Shown, from: Shown, save: () => Promise<void>): Promise<void> {
  let mine = show(item, to);
  const isNewest = () => placements.get(item.itemId) === mine;
  try {
    await save();
  } catch (e) {
    if (isNewest()) mine = show(item, from);
    throw e;
  } finally {
    notifyDataChanged();
    void caughtUp().then(() => isNewest() && change((next) => next.delete(item.itemId)));
  }
}
