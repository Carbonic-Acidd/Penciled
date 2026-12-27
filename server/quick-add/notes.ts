const BULLET = '• ';
const WROTE_BULLET = /^\s*(?:[-*•–]\s+|•)/;

const linesOf = (notes: string[]) =>
  notes.flatMap((note) => note.split('\n')).map((line) => line.replace(WROTE_BULLET, '').trim()).filter(Boolean);

export function writeNotes(notes: string[], asList = false): string {
  const lines = linesOf(notes);
  return (asList || lines.length > 1 ? lines.map((line) => BULLET + line) : lines).join('\n');
}

export function addNotes(current: string | null, notes: string[]): string {
  const kept = current?.trimEnd() ?? '';
  const lastLine = kept.slice(kept.lastIndexOf('\n') + 1);
  return [kept, writeNotes(notes, lastLine.startsWith(BULLET))].filter(Boolean).join('\n');
}

export function combineNotes(first: string | null, second: string | null, before: string | null): string | null {
  const kept = before?.trimEnd() ?? '';
  if (!first || !second?.startsWith(kept)) return second;
  return addNotes(first, [second.slice(kept.length)]);
}
