import { useSyncExternalStore } from 'react';
import { notifyDataChanged } from '../lib/data-events';
import { Toast } from './toast';

type Offer = { text: string; undo: () => Promise<void> };

let offer: Offer | null = null;
let offered = 0;
const listeners = new Set<() => void>();
const set = (next: Offer | null) => {
  offer = next;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

export const offerUndo = (text: string, undo: () => Promise<void>) => {
  offered += 1;
  set({ text, undo });
};
export const withdrawUndo = () => {
  offered += 1;
  set(null);
};

async function run(undo: () => Promise<void>) {
  const before = offered;
  set(null);
  try {
    await undo();
  } catch {
    if (offered === before) set({ text: 'Couldn’t undo. Check your connection and try again.', undo });
  }
  notifyDataChanged();
}

export function UndoOffer() {
  const current = useSyncExternalStore(subscribe, () => offer);
  if (!current) return null;
  const { text, undo } = current;
  return <Toast onClose={() => offer === current && set(null)} undo={() => void run(undo)}><span>{text}</span></Toast>;
}
