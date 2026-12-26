type Run = 'adding' | 'deleting' | 'replacing';
export type History = { past: string[]; future: string[]; text: string; run: Run | null; began: number; at: number };

const PAUSE_MS = 1000;
const LONGEST_STEP_MS = 10_000;
const MAX_STEPS = 200;

export function record(history: History | undefined, before: string, after: string, at: number): History {
  const known = history?.text === before ? history : undefined;
  const run = runOf(before, after);
  const sameStep = run !== 'replacing' && known?.run === run && at - known.at < PAUSE_MS && at - known.began < LONGEST_STEP_MS;
  const past = known?.past ?? [];
  return { past: sameStep ? past : [...past, before].slice(-MAX_STEPS), future: [], text: after, run, began: sameStep ? known.began : at, at };
}

export function stepBack(history: History | undefined, text: string): History | undefined {
  const before = history?.past.at(-1);
  if (!history || history.text !== text || before === undefined) return undefined;
  return { past: history.past.slice(0, -1), future: [...history.future, text], text: before, run: null, began: 0, at: 0 };
}

export function stepForward(history: History | undefined, text: string): History | undefined {
  const after = history?.future.at(-1);
  if (!history || history.text !== text || after === undefined) return undefined;
  return { past: [...history.past, text], future: history.future.slice(0, -1), text: after, run: null, began: 0, at: 0 };
}

function runOf(before: string, after: string): Run {
  const shortest = Math.min(before.length, after.length);
  let kept = after.length - caretAfter(before, after);
  for (let i = 0; kept < shortest && before[i] === after[i]; i++) kept++;
  if (kept < shortest) return 'replacing';
  return after.length < before.length ? 'deleting' : 'adding';
}

export function caretAfter(before: string, after: string): number {
  const shortest = Math.min(before.length, after.length);
  let same = 0;
  while (same < shortest && before[before.length - 1 - same] === after[after.length - 1 - same]) same++;
  return after.length - same;
}
