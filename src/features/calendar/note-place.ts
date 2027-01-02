export const NOTE_GROW = 10;

type Box = { left: number; top: number; right: number; bottom: number };

const within = (start: number, size: number, min: number, max: number) => Math.max(min, Math.min(start, max - size));

export function notePlace(cell: Pick<Box, 'left' | 'top'>, note: { width: number; height: number }, bounds: Box) {
  const maxHeight = bounds.bottom - bounds.top;
  const left = within(cell.left - NOTE_GROW, note.width, bounds.left, bounds.right);
  const top = within(cell.top - NOTE_GROW, Math.min(note.height, maxHeight), bounds.top, bounds.bottom);
  return { left, top, maxHeight, originX: cell.left - left, originY: cell.top - top };
}
