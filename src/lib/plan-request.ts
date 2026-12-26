import type { Tables } from '../../shared/database.types';

type Listener = (work: Tables<'coursework'>) => void;

const listeners = new Set<Listener>();

export const requestPlanTime: Listener = (work) => listeners.forEach((listener) => listener(work));

export function onPlanTimeRequest(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
