import { editDistance, isTypo } from '../../../shared/typo';
import { byDate, fold, hit, matchEntries, type Entry } from './find-matches';

export type Guess = { typed: string; meant: string | null };
export type Found = { kind: 'exact'; found: Entry[] } | { kind: 'close'; found: Entry[]; words: Guess[] };

type Word = { folded: string; shown: string };
type Near = { words: Word[]; pairs: Word[] };
type Part = { text: string; chunk: number };
type Step = { parts: Part[]; cost: number; inside: boolean; meant: string | null };

const PREFIX_LETTERS = 5;
const MOST_WORDS = 12;
const NOT_A_WORD = /[^\p{L}\p{M}\p{N}'’]+/u;
const hasDigit = (text: string) => /\p{N}/u.test(text);
const nearCache = new WeakMap<Entry, Near>();

function nearOf(entry: Entry): Near {
  const cached = nearCache.get(entry);
  if (cached) return cached;
  const fields = entry.near.split('\n').map((field) => field.split(NOT_A_WORD).filter(Boolean).map((shown) => ({ shown, folded: fold(shown) })));
  const near = {
    words: fields.flat(),
    pairs: fields.flatMap((words) => words.slice(1).map((word, i) => ({ folded: words[i].folded + word.folded, shown: `${words[i].shown} ${word.shown}` }))),
  };
  nearCache.set(entry, near);
  return near;
}

const letters = (word: string) => {
  let mask = 0;
  for (let i = 0; i < word.length; i++) mask |= 1 << (word.charCodeAt(i) & 31);
  return mask;
};

function missesTooMany(said: string, word: string): boolean {
  let missing = letters(said) & ~letters(word);
  for (let allowed = said.length >= 8 ? 2 : 1; allowed > 0; allowed--) missing &= missing - 1;
  return missing !== 0;
}

function prefixCost(said: string, word: string): number {
  if (said.length < PREFIX_LETTERS || said[0] !== word[0]) return Infinity;
  if (word.startsWith(said)) return 0;
  const budget = said.length >= 8 ? 2 : 1;
  let best = Infinity;
  const shortest = said.length === PREFIX_LETTERS ? said.length + 1 : said.length - budget;
  for (let length = shortest; length <= Math.min(word.length - 1, said.length + budget); length++) {
    best = Math.min(best, editDistance(said, word.slice(0, length)));
  }
  return best <= budget ? best : Infinity;
}

function typoCost(said: string, word: string): number | null {
  const cost = Math.min(isTypo(said, word) ? editDistance(said, word) : Infinity, prefixCost(said, word));
  return cost === Infinity ? null : cost;
}

function distance(said: string, word: string): number | null {
  if (said === word) return 0;
  if (hasDigit(said) || hasDigit(word) || missesTooMany(said, word)) return null;
  const direct = typoCost(said, word);
  if (direct !== null || said.length < PREFIX_LETTERS || said[0] !== word[1] || said[1] !== word[0]) return direct;
  const unswapped = typoCost(said[1] + said[0] + said.slice(2), word);
  return unswapped !== null && unswapped < (said.length >= 8 ? 2 : 1) ? unswapped + 1 : null;
}

type Match = { cost: number; meant: string } | null;

function closest(said: string, near: Near, seen: Map<string, number | null>): Match {
  let cost = Infinity;
  let gap = Infinity;
  let meant = '';
  const consider = (word: Word) => {
    if (word.folded[0] !== said[0] && word.folded[1] !== said[0]) return;
    let next = seen.get(word.folded);
    if (next === undefined) seen.set(word.folded, (next = distance(said, word.folded)));
    if (next === null || next > cost) return;
    const off = Math.abs(word.folded.length - said.length);
    if (next === cost && off >= gap) return;
    cost = next;
    gap = off;
    meant = word.shown;
  };
  near.words.forEach(consider);
  near.pairs.forEach(consider);
  return meant ? { cost, meant } : null;
}

function matcher() {
  const seen = new Map<string, Map<string, number | null>>();
  return (said: string, near: Near) => {
    let words = seen.get(said);
    if (!words) seen.set(said, (words = new Map()));
    return closest(said, near, words);
  };
}

const total = (steps: Step[]) => steps.reduce((sum, step) => sum + step.cost, 0);
const cheaper = (a: Step[] | null, b: Step[] | null) => (a && b ? (total(b) < total(a) ? b : a) : (a ?? b));

const inWord = (char: string | undefined) => char !== undefined && /[\p{L}\p{N}]/u.test(char);

function hasNumber(text: string, said: string): boolean {
  for (let i = text.indexOf(said); i !== -1; i = text.indexOf(said, i + 1)) {
    if (!inWord(text[i - 1]) && !inWord(text[i + said.length])) return true;
  }
  return false;
}

function sureHit(text: string, said: string) {
  if (hasDigit(said)) return hasNumber(text, said) ? 'start' : null;
  const found = hit(text, said);
  return said.length === 1 && found === 'inside' ? null : found;
}

function cover(entry: Entry, parts: Part[], match: ReturnType<typeof matcher>): Step[] | null {
  const near = nearOf(entry);
  const found = parts.map((part) => sureHit(entry.text, part.text));
  const from: (Step[] | null)[] = [];
  from[parts.length] = [];
  for (let i = parts.length - 1; i >= 0; i--) {
    const first = parts[i];
    const rest = from[i + 1];
    const single = rest && (found[i] ? { cost: 0, meant: null } : match(first.text, near));
    let best = rest && single ? [{ parts: [first], inside: found[i] === 'inside', ...single }, ...rest] : null;
    const second = parts[i + 1];
    const after = from[i + 2];
    if (second && after && !(found[i] && found[i + 1])) {
      const both = match(first.text + second.text, near);
      if (both) best = cheaper(best, [{ parts: [first, second], inside: false, ...both }, ...after]);
    }
    if (!best && !from[i + 1]) return null;
    from[i] = best;
  }
  return from[0];
}

function guesses(entry: Entry, typed: string[], steps: Step[]): Guess[] {
  const groups: { from: number; to: number; steps: Step[] }[] = [];
  for (const step of steps) {
    const from = step.parts[0].chunk;
    const to = step.parts[step.parts.length - 1].chunk;
    const last = groups[groups.length - 1];
    if (last && from <= last.to) Object.assign(last, { to, steps: [...last.steps, step] });
    else groups.push({ from, to, steps: [step] });
  }
  return groups.map(({ from, to, steps }) => {
    const said = typed.slice(from, to + 1).join(' ');
    const meant = steps.map((step) => step.meant ?? step.parts[0].text).join(' ');
    return { typed: said, meant: hit(entry.text, fold(said)) ? null : meant };
  });
}

export function findEntries(entries: Entry[], query: string): Found {
  const exact = matchEntries(entries, query);
  const typed = query.split(/\s+/).filter(Boolean);
  const parts = typed.flatMap((word, chunk) => fold(word).split(NOT_A_WORD).filter(Boolean).map((text) => ({ text, chunk })));
  if (exact.length || parts.length > MOST_WORDS || !parts.some((part) => part.text.length > 1)) return { kind: 'exact', found: exact };
  const match = matcher();
  const close = entries
    .flatMap((entry) => {
      const steps = cover(entry, parts, match);
      return steps ? [{ entry, steps, cost: total(steps), inside: steps.some((s) => s.inside) }] : [];
    })
    .sort((a, b) => a.cost - b.cost || Number(a.inside) - Number(b.inside) || byDate(a.entry, b.entry));
  if (!close.length) return { kind: 'exact', found: [] };
  return { kind: 'close', found: close.map((c) => c.entry), words: guesses(close[0].entry, typed, close[0].steps) };
}
