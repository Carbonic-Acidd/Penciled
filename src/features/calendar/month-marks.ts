import type { CalendarItem, ItemType } from './build-items';

/** How an item looks in a phone month cell, where there's no room for text. */
export type MarkShape = 'bar' | 'diamond' | 'dot';

// Classes and events are bars; exams and quizzes (in a class's slot too) are diamonds; assignments and projects are dots.
const SHAPE: Record<ItemType, MarkShape> = { class: 'bar', event: 'bar', exam: 'diamond', quiz: 'diamond', assignment: 'dot', project: 'dot' };

export const markShape = (i: Pick<CalendarItem, 'type'>): MarkShape => SHAPE[i.type];

/** Small marks side by side in one line: 4 diamonds (8px, 2px apart) fit a 375px-wide phone's cell. */
export const MARKS_PER_ROW = 4;
/** Lines of marks a cell holds before "+N" (a row of small marks or one bar each), as many as the cell had before. */
export const MARK_LINES = 4;

export type PackedMarks = {
  /** Diamonds first, then dots, each in time order; MARKS_PER_ROW to a row. */
  rows: CalendarItem[][];
  bars: CalendarItem[];
  /** Items left out, shown as "+N"; never 1, since that line fits the one item itself. */
  more: number;
};

const byTime = (a: CalendarItem, b: CalendarItem) => a.startsAt.getTime() - b.startsAt.getTime();

/**
 * Lays out one phone month cell. Small marks share lines, so a busy day fits without "+N".
 * Deadlines come first: when the cell is full they keep at least two lines, and bars get what's left.
 */
export function packMarks(items: CalendarItem[]): PackedMarks {
  const sorted = [...items].sort(byTime);
  const small = [...sorted.filter((i) => markShape(i) === 'diamond'), ...sorted.filter((i) => markShape(i) === 'dot')];
  const bars = sorted.filter((i) => markShape(i) === 'bar');
  const smallRows = Math.ceil(small.length / MARKS_PER_ROW);
  let shownRows = smallRows;
  let shownBars = bars.length;
  if (smallRows + bars.length > MARK_LINES) {
    shownRows = Math.min(smallRows, Math.max(2, MARK_LINES - bars.length));
    shownBars = Math.min(bars.length, MARK_LINES - shownRows);
  }
  let shownSmall = Math.min(small.length, shownRows * MARKS_PER_ROW);
  // A "+1" would take a line of its own: show the item there instead.
  if (small.length - shownSmall + bars.length - shownBars === 1) {
    if (shownBars < bars.length) shownBars++;
    else shownSmall++;
  }
  const rows: CalendarItem[][] = [];
  for (let n = 0; n < shownSmall; n += MARKS_PER_ROW) rows.push(small.slice(n, Math.min(n + MARKS_PER_ROW, shownSmall)));
  return { rows, bars: bars.slice(0, shownBars), more: small.length - shownSmall + bars.length - shownBars };
}
