import { caretAfter } from './undo-history';

export const STYLES = ['bold', 'italic', 'underline', 'strike', 'highlight'] as const;
export type Style = (typeof STYLES)[number];
export type List = 'bullet' | 'number' | 'check';
export type Note = { text: string; styles: readonly number[] };
export type Selected = Note & { start: number; end: number };
export type Line = { at: number; mark: string; kind: 'plain' | 'bullet' | 'number' | 'open' | 'done'; text: string };

const GAP = '\u2002';
const MARKS: Record<List, string> = { bullet: `•${GAP}`, number: `1.${GAP}`, check: `☐${GAP}` };
const DONE = '☒';
const MARKED = /^(?:[•☐☒]|\d{1,4}\.)\u2002/;
const FIRST_SWITCH = 0x206a;
const SWITCHES = /[\u206a-\u206e]/g;

const bit = (style: Style) => 1 << STYLES.indexOf(style);
export const hasStyle = (styles: number, style: Style) => (styles & bit(style)) !== 0;
export const flipStyle = (styles: number, style: Style) => styles ^ bit(style);

export const plainText = (body: string) => body.replace(SWITCHES, '');

export function readNote(body: string): Note {
  let text = '';
  let on = 0;
  const styles: number[] = [];
  for (let i = 0; i < body.length; i++) {
    const style = body.charCodeAt(i) - FIRST_SWITCH;
    if (style >= 0 && style < STYLES.length) on ^= 1 << style;
    else {
      text += body[i];
      styles.push(on);
    }
  }
  return { text, styles };
}

export function writeNote({ text, styles }: Note): string {
  let on = 0;
  const switchTo = (next: number) => {
    const changed = STYLES.filter((style) => hasStyle(on ^ next, style));
    on = next;
    return changed.map((style) => String.fromCharCode(FIRST_SWITCH + STYLES.indexOf(style))).join('');
  };
  let body = '';
  for (let i = 0; i < text.length; i++) body += switchTo(styles[i]) + text[i];
  return body + switchTo(0);
}

function kindOf(mark: string): Line['kind'] {
  if (!mark) return 'plain';
  if (mark === MARKS.bullet) return 'bullet';
  if (mark === MARKS.check) return 'open';
  return mark.startsWith(DONE) ? 'done' : 'number';
}

export function readLines(text: string): Line[] {
  let at = 0;
  return text.split('\n').map((raw) => {
    const mark = MARKED.exec(raw)?.[0] ?? '';
    const line = { at, mark, kind: kindOf(mark), text: raw.slice(mark.length) };
    at += raw.length + 1;
    return line;
  });
}

const listOf = ({ kind }: Line): List | null => (kind === 'plain' ? null : kind === 'open' || kind === 'done' ? 'check' : kind);
const wordsAt = (line: Line) => line.at + line.mark.length;
const endOf = (line: Line) => wordsAt(line) + line.text.length;
const lineAt = (lines: Line[], at: number) => lines.findLast((line) => line.at <= at) ?? lines[0];

export function looksOf({ text, styles }: Note) {
  const lists = new Set(readLines(text).map(listOf));
  return { formatted: styles.some((on) => on) || lists.has('bullet') || lists.has('number') || lists.has('check'), hasChecks: lists.has('check') };
}

type Edit = { at: number; removed: number; inserted: string; style?: number };

function editAll(note: Selected, edits: Edit[]): Selected {
  let text = '';
  const styles: number[] = [];
  let from = 0;
  const keep = (to: number) => {
    text += note.text.slice(from, to);
    for (let i = from; i < to; i++) styles.push(note.styles[i]);
  };
  for (const { at, removed, inserted, style = note.styles[at - 1] ?? 0 } of edits) {
    keep(at);
    text += inserted;
    for (let i = 0; i < inserted.length; i++) styles.push(style);
    from = at + removed;
  }
  keep(note.text.length);
  const moved = (pos: number) => {
    let by = 0;
    for (const { at, removed, inserted } of edits) {
      if (pos < at) break;
      if (pos < at + removed) return at + by + inserted.length;
      by += inserted.length - removed;
    }
    return pos + by;
  };
  return { text, styles, start: moved(note.start), end: moved(note.end) };
}

const splice = (note: Selected, at: number, removed: number, inserted: string, style?: number) => editAll(note, [{ at, removed, inserted, style }]);

export function renumber(note: Selected): Selected {
  const edits: Edit[] = [];
  let number = 0;
  for (const line of readLines(note.text)) {
    number = line.kind === 'number' ? number + 1 : 0;
    const mark = `${number}.${GAP}`;
    if (number && line.mark !== mark) edits.push({ at: line.at, removed: line.mark.length, inserted: mark });
  }
  return edits.length ? editAll(note, edits) : note;
}

function chosenLines({ text, start, end }: Selected): Line[] {
  const lines = readLines(text);
  if (start === end) return [lineAt(lines, start)];
  const from = lineAt(lines, start).at;
  const chosen = lines.filter((line) => line.at >= from && line.at < end);
  const filled = chosen.filter((line) => line.mark || line.text.trim());
  return filled.length ? filled : chosen;
}

export const isList = (note: Selected, list: List) => chosenLines(note).every((line) => listOf(line) === list);

export function toggleList(note: Selected, list: List): Selected {
  const lines = chosenLines(note);
  const [first] = lines;
  if (note.start === note.end && !first.mark && first.text.trim()) {
    const opened = splice(note, endOf(first), 0, `\n${MARKS[list]}`, 0);
    const caret = endOf(first) + 1 + MARKS[list].length;
    return renumber({ ...opened, start: caret, end: caret });
  }
  const removing = isList(note, list);
  const changing = lines.filter((line) => removing || listOf(line) !== list);
  return renumber(editAll(note, changing.map((line) => ({ at: line.at, removed: line.mark.length, inserted: removing ? '' : MARKS[list] }))));
}

function wordPlaces({ text, start, end }: Selected): number[] {
  return readLines(text).flatMap((line) => {
    const from = Math.max(start, wordsAt(line));
    return Array.from({ length: Math.max(0, Math.min(end, endOf(line)) - from) }, (_, i) => from + i);
  });
}

export function stylesAt(note: Selected): number {
  const places = wordPlaces(note);
  if (!places.length) return note.styles[note.start - 1] ?? 0;
  return places.reduce((shared, i) => shared & note.styles[i], ~0);
}

export function toggleStyle(note: Selected, style: Style): Selected | null {
  const words = new Set(wordPlaces(note));
  if (!words.size) return null;
  const removing = hasStyle(stylesAt(note), style);
  const changes = (i: number) => (removing ? i >= note.start && i < note.end : words.has(i));
  return { ...note, styles: note.styles.map((styles, i) => (changes(i) && hasStyle(styles, style) === removing ? flipStyle(styles, style) : styles)) };
}

export function tick(note: Selected, at: number): Selected {
  const mark = note.text.startsWith(MARKS.check, at) ? DONE : MARKS.check[0];
  return { ...note, text: note.text.slice(0, at) + mark + note.text.slice(at + 1) };
}

type Typed = { note: Selected; from: number; removed: number; inserted: string };

const splitsEmoji = (text: string, at: number) => /[\udc00-\udfff]/.test(text[at] ?? '') && /[\ud800-\udbff]/.test(text[at - 1] ?? '');

function readTyping(before: Note, after: string, caret: number, armed?: number): Typed {
  const typedUpToCaret = before.text.endsWith(after.slice(caret));
  let kept = after.length - (typedUpToCaret ? caret : caretAfter(before.text, after));
  if (splitsEmoji(after, after.length - kept)) kept--;
  const most = Math.min(before.text.length, after.length) - kept;
  let from = 0;
  while (from < most && before.text[from] === after[from]) from++;
  if (splitsEmoji(before.text, from) || splitsEmoji(after, from)) from--;
  const inserted = plainText(after.slice(from, after.length - kept));
  const removed = before.text.length - kept - from;
  const style = armed ?? before.styles[removed ? from : from - 1] ?? 0;
  const at = from + inserted.length;
  return { note: { ...splice({ ...before, start: at, end: at }, from, removed, inserted, style), start: at, end: at }, from, removed, inserted };
}

export const composeInto = (before: Note, after: string, caret: number, armed?: number) => readTyping(before, after, caret, armed).note;

export function typeInto(before: Note, after: string, caret: number, armed?: number): Selected {
  const typed = readTyping(before, after, caret, armed);
  return renumber(typed.inserted === '\n' ? carryList(typed) : tidyMarks(before, typed));
}

function carryList({ note, from }: Typed): Selected {
  const lines = readLines(note.text);
  const above = lineAt(lines, from);
  const list = listOf(above);
  if (!list || from < wordsAt(above)) return note;
  const below = lineAt(lines, note.start);
  if (above.text) return below.mark ? note : splice(note, note.start, 0, MARKS[list]);
  if (!below.text && !below.mark) return splice(note, above.at, above.mark.length + 1, '');
  return splice(splice(note, note.start, 0, above.mark), above.at, above.mark.length, MARKS[list]);
}

function tidyMarks(before: Note, { note, from, removed, inserted }: Typed): Selected {
  const lines = readLines(before.text);
  const first = lineAt(lines, from);
  const cutEnd = from + removed;
  const last = lineAt(lines, cutEnd);
  let next = note;
  if (removed && cutEnd > last.at && cutEnd < wordsAt(last)) next = splice(next, next.start, wordsAt(last) - cutEnd, '');
  if (removed && from > first.at && from < wordsAt(first) && cutEnd >= wordsAt(first)) next = splice(next, first.at, from - first.at, '');
  if (first.mark && from === wordsAt(first) && MARKED.test(inserted)) {
    const wordsLeft = lineAt(readLines(next.text), next.start).text;
    if (inserted.endsWith('\n') && wordsLeft) next = splice(next, next.start, 0, first.mark);
    return splice(next, first.at, first.mark.length, '');
  }
  const caret = next.start;
  const mark = MARKED.exec(next.text.slice(caret))?.[0];
  const joined = removed && mark && before.text[cutEnd - 1] === '\n' && lineAt(readLines(next.text), caret).at < caret;
  return joined ? { ...splice(next, caret, mark.length, ''), start: caret, end: caret } : next;
}

export function outsideMark(text: string, caret: number, previous: { text: string; at: number }): number {
  const line = lineAt(readLines(text), caret);
  const words = wordsAt(line);
  if (caret >= words) return caret;
  const steppedLeft = previous.text === text && previous.at === words && caret === words - 1;
  return steppedLeft && line.at > 0 ? line.at - 1 : words;
}

export function pencilLine(width: number, seed: number): string {
  const steps = Math.max(1, Math.round(width / 28));
  const wobble = (i: number) => Math.round(Math.sin(seed * 12.9 + i * 4.7) * 16) / 10;
  const x = (i: number) => Math.round((width * i * 10) / steps) / 10;
  const curves = Array.from({ length: steps }, (_, i) => `Q${x(i + 0.5)} ${4 + wobble(2 * i + 1)} ${x(i + 1)} ${4 + wobble(2 * i + 2) / 2}`);
  return `M0 ${4 + wobble(0) / 2}${curves.join('')}`;
}
