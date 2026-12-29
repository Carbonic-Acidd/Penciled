export type NoteLine = { index: number; text: string };
export type NoteTarget = { tabId: string; line: NoteLine | null };

export const noteOpeners = new Set<(target: NoteTarget) => boolean>();

export function openNote(target: NoteTarget) {
  for (const open of noteOpeners) if (open(target)) return;
}

export function lineSpan(body: string, { index, text }: NoteLine): [number, number] | null {
  const lines = body.split('\n');
  const at = lines[index] === text ? index : lines.indexOf(text);
  if (at === -1) return null;
  const start = lines.slice(0, at).reduce((sum, line) => sum + line.length + 1, 0);
  return [start, start + text.length];
}
