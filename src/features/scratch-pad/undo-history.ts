type Run = 'adding' | 'deleting' | 'replacing';
export type Carets = { was: number; caret: number };
type Step = { text: string; carets?: Carets };
export type History = { past: Step[]; future: Step[]; text: string; caret?: number; run: Run | null; began: number; at: number };

const PAUSE_MS = 1000;
const LONGEST_STEP_MS = 10_000;
const MAX_STEPS = 200;

export function record(history: History | undefined, before: string, after: string, at: number, carets?: Carets): History {
  const known = history?.text === before ? history : undefined;
  const run = carets ? 'replacing' : runOf(before, after);
  const sameStep = run !== 'replacing' && known?.run === run && at - known.at < PAUSE_MS && at - known.began < LONGEST_STEP_MS;
  const past = known?.past ?? [];
  return { past: sameStep ? past : [...past, { text: before, carets }].slice(-MAX_STEPS), future: [], text: after, run, began: sameStep ? known.began : at, at };
}

export function stepBack(history: History | undefined, text: string): History | undefined {
  const step = history?.past.at(-1);
  if (!history || history.text !== text || !step) return undefined;
  const future = [...history.future, { text, carets: step.carets }];
  return { past: history.past.slice(0, -1), future, text: step.text, caret: step.carets?.was, run: null, began: 0, at: 0 };
}

export function stepForward(history: History | undefined, text: string): History | undefined {
  const step = history?.future.at(-1);
  if (!history || history.text !== text || !step) return undefined;
  const past = [...history.past, { text, carets: step.carets }];
  return { past, future: history.future.slice(0, -1), text: step.text, caret: step.carets?.caret, run: null, began: 0, at: 0 };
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
