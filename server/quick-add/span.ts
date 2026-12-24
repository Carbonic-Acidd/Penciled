import type { QuickAddParse } from '../../shared/quick-add.js';

export type DateSpan = { from: string; to: string };

export function readSpan(text: string, now: Date, tz: string): (DateSpan & { rest: string }) | null {
  throw new Error('not implemented');
}

export function readRule(text: string, now: Date, tz: string): QuickAddParse {
  throw new Error('not implemented');
}
