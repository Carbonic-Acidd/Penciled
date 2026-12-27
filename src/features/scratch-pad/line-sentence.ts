import type { QuickAddResult } from '../../../shared/quick-add';

export type SentLine = { tabId: string; sentence: string; nth: number };

const BULLET = /^\s*(?:(?:[-*•☐☒]|\d+\.)(?:\s+|$))?/;

export function lineAt(value: string, caret: number) {
  const start = caret > 0 ? value.lastIndexOf('\n', caret - 1) + 1 : 0;
  const next = value.indexOf('\n', caret);
  const line = readLine(start, value.slice(start, next < 0 ? value.length : next));
  const above = value.slice(0, start).split('\n').slice(0, -1);
  return { ...line, nth: above.filter((text) => readLine(0, text).sentence === line.sentence).length };
}

export function findLine(value: string, sentence: string, nth = 0) {
  let start = 0;
  let left = nth;
  for (const text of value.split('\n')) {
    const line = readLine(start, text);
    if (line.sentence === sentence && !left--) return line;
    start += text.length + 1;
  }
}

function readLine(start: number, text: string) {
  const skip = BULLET.exec(text)?.[0].length ?? 0;
  return { start, from: start + skip, to: start + text.trimEnd().length, sentence: text.slice(skip).trim() };
}

export const sameLine = (a: SentLine, b: SentLine) => a.tabId === b.tabId && a.sentence === b.sentence && a.nth === b.nth;

export function addedMessage({ summary, action, items }: Pick<QuickAddResult, 'summary' | 'action'> & { items?: readonly unknown[] }) {
  return (items?.length ?? 1) === 1 && action === 'add' ? `Added ${summary}` : summary;
}
