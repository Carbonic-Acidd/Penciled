const BULLET = '• ';
const WROTE_BULLET = /^\s*(?:[-*•–]\s+|•)/;

const linesOf = (notes: string[]) =>
  notes.flatMap((note) => note.split('\n')).map((line) => line.replace(WROTE_BULLET, '').trim()).filter(Boolean);

export function writeNotes(notes: string[], asList = false): string {
  const lines = linesOf(notes);
  return (asList || lines.length > 1 ? lines.map((line) => BULLET + line) : lines).join('\n');
}

export type NoteEdit = { notes: string[]; replace: boolean };

function addNotes(current: string, notes: string[]): string {
  const lastLine = current.slice(current.lastIndexOf('\n') + 1);
  return [current, writeNotes(notes, lastLine.startsWith(BULLET))].filter(Boolean).join('\n');
}

export function notesAfter(current: string | null, edits: NoteEdit[]): string | null {
  const replaced = edits.findLast((edit) => edit.replace);
  const start = replaced ? writeNotes(replaced.notes) : (current?.trimEnd() ?? '');
  return edits.filter((edit) => !edit.replace).reduce((text, { notes }) => addNotes(text, notes), start) || null;
}
