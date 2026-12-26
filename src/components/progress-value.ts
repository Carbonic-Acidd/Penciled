/** Pure rules for the project progress control (0–100%) on the item sheets. */

/** A whole percentage, 0–100. Anything that isn't a number counts as 0. */
export function clampProgress(n: number): number {
  return Number.isFinite(n) ? Math.max(0, Math.min(100, Math.round(n))) : 0;
}

/**
 * Notches: ten cells of 10%. Tapping a cell fills the bar up to it; tapping the cell that already ends the bar
 * steps back one, so a single tap can still reach 0 (tap the first cell at 10%).
 */
export function notchValue(current: number, cell: number): number {
  const to = clampProgress((cell + 1) * 10);
  return to === roundUpToTen(current) ? to - 10 : to;
}

/** The notch a value fills up to: 45% shows five cells, so tapping the fifth steps back to 40. */
function roundUpToTen(n: number): number {
  return Math.ceil(clampProgress(n) / 10) * 10;
}

export function notchTurn(from: number, to: number, cell: number): number {
  const first = to >= from ? Math.floor(from / 10) : Math.ceil(from / 10) - 1;
  return Math.max(0, to >= from ? cell - first : first - cell);
}

/** What the control says: "Not started", "40%" or "Finished". */
export function progressLabel(n: number): string {
  const v = clampProgress(n);
  return v === 0 ? 'Not started' : v === 100 ? 'Finished' : `${v}%`;
}
