import type { ChangeEvent } from 'react';
import { showCaret } from '../../components/sketch-keyboard/show-caret';
import type { Carets } from './undo-history';

const MARKER = /^([ \t]*)(?:([-*•])|(\d{1,3})([.)])) /;

export function continueList(before: string, after: string, caret: number): ({ text: string } & Carets) | null {
  const head = after.slice(0, caret - 1);
  const tail = after.slice(caret);
  const was = before.length - tail.length;
  if (after[caret - 1] !== '\n' || was < head.length || !before.startsWith(head) || !before.endsWith(tail)) return null;
  const deleted = was > head.length && before[head.length] === '\n';
  if (deleted) return null;
  const from = head.lastIndexOf('\n') + 1;
  const marked = MARKER.exec(head.slice(from));
  if (!marked) return null;
  const [marker, indent, bullet, digits, mark] = marked;
  const number = Number(digits);
  const rest = tail.split('\n', 1)[0];
  if (was === head.length && !(head.slice(from + marker.length) + rest).trim()) {
    const below = tail.slice(rest.length);
    return { text: head.slice(0, from) + (digits ? renumber(below, indent, mark, number + 1, number) : below), caret: from, was };
  }
  const moved = tail.replace(/^[ \t]+/, '');
  const start = `${head}\n${indent}${bullet ?? `${number + 1}${mark}`} `;
  return { text: start + (digits ? renumber(moved, indent, mark, number + 1, number + 2) : moved), caret: start.length, was };
}

function renumber(text: string, indent: string, mark: string, old: number, now: number): string {
  const lines = text.split('\n');
  for (let i = 1; i < lines.length; i++) {
    const marked = MARKER.exec(lines[i]);
    if (!marked || marked[1] !== indent || marked[4] !== mark || Number(marked[3]) !== old + i - 1) break;
    lines[i] = `${indent}${now + i - 1}${mark} ${lines[i].slice(marked[0].length)}`;
  }
  return lines.join('\n');
}

export function typeInList(event: ChangeEvent<HTMLTextAreaElement>, before: string, type: (body: string, carets?: Carets) => void) {
  const el = event.target;
  const native = event.nativeEvent;
  const typedReturn = !(native instanceof InputEvent) || (!native.isComposing && /^insert(LineBreak|Paragraph)$/.test(native.inputType));
  const list = typedReturn ? continueList(before, el.value, el.selectionStart) : null;
  if (!list) return type(el.value);
  el.value = list.text;
  el.setSelectionRange(list.caret, list.caret);
  type(list.text, list);
  showCaret(el);
}
