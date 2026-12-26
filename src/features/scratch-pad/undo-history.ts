type Run = 'adding' | 'deleting';
export type History = { past: string[]; future: string[]; text: string; run: Run | null; at: number };

const PAUSE_MS = 1000;
const MAX_STEPS = 200;

export function record(history: History | undefined, before: string, after: string, at: number): History {
  const known = history?.text === before ? history : undefined;
  const run: Run = after.length < before.length ? 'deleting' : 'adding';
  const sameStep = known?.run === run && at - known.at < PAUSE_MS;
  const past = known?.past ?? [];
  return { past: sameStep ? past : [...past, before].slice(-MAX_STEPS), future: [], text: after, run, at };
}

export function stepBack(history: History | undefined, text: string): History | undefined {
  const before = history?.past.at(-1);
  if (!history || history.text !== text || before === undefined) return undefined;
  return { past: history.past.slice(0, -1), future: [...history.future, text], text: before, run: null, at: 0 };
}

export function stepForward(history: History | undefined, text: string): History | undefined {
  const after = history?.future.at(-1);
  if (!history || history.text !== text || after === undefined) return undefined;
  return { past: [...history.past, text], future: history.future.slice(0, -1), text: after, run: null, at: 0 };
}

export function caretAfter(before: string, after: string): number {
  const shortest = Math.min(before.length, after.length);
  let same = 0;
  while (same < shortest && before[before.length - 1 - same] === after[after.length - 1 - same]) same++;
  return after.length - same;
}
