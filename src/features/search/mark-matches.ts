import { fold, startsWord, type Entry } from './find-matches';

export type Piece = { text: string; marked: boolean };
type Range = { from: number; to: number };

const BEFORE = 20;
const AFTER = 32;
const characters = new Intl.Segmenter();
const plain = (text: string) => fold(text).replace(/ς/g, 'σ');
const queryWords = (query: string) => plain(query).split(/\s+/).filter(Boolean);

function flatten(text: string) {
  let flat = '';
  const origin: Range[] = [];
  for (const { segment, index } of characters.segment(text)) {
    const folded = plain(segment);
    flat += folded;
    for (let i = 0; i < folded.length; i++) origin.push({ from: index, to: index + segment.length });
  }
  return { flat, origin };
}

function hitsOf({ flat, origin }: ReturnType<typeof flatten>, word: string) {
  const hits: (Range & { start: boolean })[] = [];
  for (let i = flat.indexOf(word); i !== -1; i = flat.indexOf(word, i + 1)) {
    hits.push({ from: origin[i].from, to: origin[i + word.length - 1].to, start: startsWord(flat, i) });
  }
  return hits;
}

function split(text: string, ranges: Range[]): Piece[] {
  const merged: Range[] = [];
  for (const { from, to } of [...ranges].sort((a, b) => a.from - b.from)) {
    const last = merged.at(-1);
    if (last && from <= last.to) last.to = Math.max(last.to, to);
    else merged.push({ from, to });
  }
  const pieces: Piece[] = [];
  let done = 0;
  for (const { from, to } of merged) {
    pieces.push({ text: text.slice(done, from), marked: false }, { text: text.slice(from, to), marked: true });
    done = to;
  }
  pieces.push({ text: text.slice(done), marked: false });
  return pieces.filter((piece) => piece.text);
}

export function markMatches(texts: string[], query: string): Piece[][] {
  const flattened = texts.map(flatten);
  const ranges: Range[][] = texts.map(() => []);
  for (const word of queryWords(query)) {
    const hits = flattened.map((text) => hitsOf(text, word));
    const anyStart = hits.some((inText) => inText.some((hit) => hit.start));
    hits.forEach((inText, i) => ranges[i].push(...inText.filter((hit) => hit.start || !anyStart)));
  }
  return texts.map((text, i) => split(text, ranges[i]));
}

function around(line: string, { from, to }: Range) {
  const boundary = (i: number) => characters.segment(line).containing(i)?.index ?? line.length;
  let start = Math.max(0, from - BEFORE);
  let end = Math.min(line.length, Math.max(to, from + AFTER));
  if (start > 0) {
    const space = line.indexOf(' ', start - 1);
    start = space !== -1 && space < from ? space + 1 : boundary(start);
  }
  if (end < line.length) {
    const space = line.lastIndexOf(' ', end);
    end = space >= to ? space : boundary(end);
  }
  return `${start > 0 ? '…' : ''}${line.slice(start, end)}${end < line.length ? '…' : ''}`;
}

function firstHit(line: string, words: string[]) {
  let inside: Range | null = null;
  let at = 0;
  for (const chunk of line.split(' ')) {
    const flat = plain(chunk);
    if (words.some((word) => flat.includes(word))) {
      const hits = words.flatMap((word) => hitsOf(flatten(chunk), word)).sort((a, b) => a.from - b.from);
      const best = hits.find((hit) => hit.start) ?? hits[0];
      const range = { from: at + best.from, to: at + best.to };
      if (best.start) return { range, start: true };
      inside ??= range;
    }
    at += chunk.length + 1;
  }
  return inside && { range: inside, start: false };
}

export function snippet(parts: string[], words: string[]): string | null {
  const found = parts.flatMap((part) => {
    const line = part.replace(/\s+/g, ' ').trim();
    const hit = words.some((word) => plain(line).includes(word)) && firstHit(line, words);
    return hit ? [{ line, ...hit }] : [];
  });
  const best = found.find((hit) => hit.start) ?? found[0];
  return best ? around(best.line, best.range) : null;
}

export function explain({ title, detail, tail, hidden }: Pick<Entry, 'title' | 'detail' | 'tail' | 'hidden'>, query: string) {
  const visible = [plain(title), plain(tail)];
  const unseen = queryWords(query).filter((word) => !visible.some((text) => text.includes(word)));
  const line = unseen.length ? snippet(hidden, unseen) : null;
  const [titlePieces, tailPieces, linePieces = null] = markMatches([title, tail, ...(line ? [line] : [])], query);
  const head: Piece = { text: detail.slice(0, detail.length - tail.length), marked: false };
  return { title: titlePieces, detail: [head, ...tailPieces], hidden: linePieces };
}
