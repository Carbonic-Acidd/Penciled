// Word smarts for the quick-add keyboard: completions, next-word guesses, typo fixes to suggest and next-letter odds.
// Shared with sketch-keyboard.tsx; keep the exported signatures in step with it.
import { CALENDAR_WORDS, NAMES, WORDS } from './keyboard-wordlist';

/** Known words: the built-in list plus the user's own (class names, event titles) and kept words. */
export type Lexicon = {
  /** The user's own and kept words, lowercased. */
  own: Set<string>;
  /** Own words' rank (negative, so they sort ahead of every built-in word). */
  ownRank: Map<string, number>;
  /** Own words' display casing, when it isn't the built-in one ("Tatte", "CS3500"). */
  ownDisplay: Map<string, string>;
  /** Own words, lowercased and sorted, for prefix lookups. */
  ownSorted: string[];
  /** Own words prepared for typo matching. */
  ownEntries: Entry[];
  /** Next words seen after a word in the user's own phrases ("with" → "Sam"). */
  learned: Map<string, string[]>;
  /** Words the user's own phrases start with, most common first. */
  starters: string[];
  /** nextLetterOdds results by prefix. */
  odds: Map<string, Map<string, number>>;
};

export const KEPT_KEY = 'penciled.kept-words';
const KEPT_MAX = 500;
const OWN_RANK = -10000;
const KEPT_RANK = -5000;
const OWN_WEIGHT = 0.25;
const MARGIN = 0.3;
const FIRST = 0.25;

// ---------- Built-in words (shared by every lexicon, built on first use) ----------

type Base = {
  rank: Map<string, number>;
  display: Map<string, string>;
  sorted: string[];
  weight: Float64Array;
  /** Words by first letter, prepared for typo matching. */
  byFirst: Map<string, Entry[]>;
};

let base: Base | null = null;

function getBase(): Base {
  if (base) return base;
  const weights = new Map<string, number>();
  const display = new Map<string, string>();
  const add = (list: string, weightAt: (i: number) => number) => {
    const words = list.split(/\s+/).filter(Boolean);
    let i = 0;
    for (const w of words) {
      const lw = w.toLowerCase();
      if (!weights.has(lw) && w !== lw) display.set(lw, w);
      const wt = weightAt(i++);
      if (wt > (weights.get(lw) ?? 0)) weights.set(lw, wt);
    }
  };
  add(CALENDAR_WORDS, (i) => 1 / (i + 8));
  add(WORDS, (i) => 1 / (i + 1));
  add(NAMES, (i) => 1 / (6000 + i));
  const byWeight = [...weights.keys()].sort((a, b) => weights.get(b)! - weights.get(a)!);
  const rank = new Map(byWeight.map((w, i) => [w, i]));
  const sorted = [...byWeight].sort();
  const weight = Float64Array.from(sorted, (w) => 1 / (rank.get(w)! + 1));
  const byFirst = new Map<string, Entry[]>();
  for (const w of byWeight) {
    const list = byFirst.get(w[0]);
    if (list) list.push(toEntry(w));
    else byFirst.set(w[0], [toEntry(w)]);
  }
  base = { rank, display, sorted, weight, byFirst };
  return base;
}

// ---------- Keyboard geometry ----------

/** Each letter's neighbors on a QWERTY keyboard. */
const ADJ_KEYS = new Map<string, string>();
const ADJ_TABLE = new Uint8Array(128 * 128);
{
  const rows = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
  const link = (a: string | undefined, b: string | undefined) => {
    if (!a || !b) return;
    ADJ_KEYS.set(a, (ADJ_KEYS.get(a) ?? '') + b);
    ADJ_KEYS.set(b, (ADJ_KEYS.get(b) ?? '') + a);
    ADJ_TABLE[a.charCodeAt(0) * 128 + b.charCodeAt(0)] = ADJ_TABLE[b.charCodeAt(0) * 128 + a.charCodeAt(0)] = 1;
  };
  rows.forEach((row, r) => {
    for (let i = 0; i < row.length; i++) {
      link(row[i], row[i + 1]);
      if (r > 0) { link(row[i], rows[r - 1][i]); link(row[i], rows[r - 1][i + 1]); }
    }
  });
}

/** Whether two char codes are neighboring keys (false for anything off the letter rows, or undefined). */
const adjacent = (a: number, b: number | undefined) => b !== undefined && a < 128 && b < 128 && ADJ_TABLE[a * 128 + b] === 1;

// ---------- Hand-written rules ----------

const CONTRACTIONS: Record<string, string> = Object.fromEntries(
  ("don't I'm can't won't didn't isn't doesn't that's you're they're I've wasn't couldn't shouldn't wouldn't aren't " +
    "weren't haven't hasn't hadn't ain't what's there's here's where's who's you've you'll you'd they've they'll " +
    "they'd we've would've should've could've mustn't needn't y'all he's she's it'll")
    .split(' ').map((c) => [c.replace("'", '').toLowerCase(), c]),
);
/** Contractions whose bare form is also a word: fixed only at the start of a sentence. */
const START_CONTRACTIONS: Record<string, string> = { ill: "I'll", lets: "let's" };
/** Known words that still get their proper capitals when typed in lowercase. */
const PROPER_FIX = new Set(
  ("monday tuesday wednesday thursday friday saturday sunday january february april june july august september " +
    "october november december i'm i'll i've i'd").split(' '),
);
const WEEKDAYS = 'Sunday Monday Tuesday Wednesday Thursday Friday Saturday'.split(' ');

const BIGRAMS: Record<string, string> = {
  next: 'Monday Tuesday week', at: 'noon the home', due: 'Friday tomorrow tonight', by: 'Friday tomorrow tonight',
  this: 'week weekend Friday', with: 'friends my the', every: 'Monday week day', each: 'week day Monday',
  until: 'Friday tomorrow noon', from: 'home the noon', after: 'class work school', before: 'class work the',
  tomorrow: 'at morning night', today: 'at after before', tonight: 'at after with', in: 'the class person',
  for: 'the class lunch', office: 'hours', study: 'group session for', group: 'meeting project study',
  problem: 'set', final: 'exam project paper', midterm: 'exam review', exam: 'review on in', quiz: 'on in tomorrow',
  review: 'session for', lab: 'report due at', class: 'canceled at tomorrow', meeting: 'with at tomorrow',
  meet: 'with at up', call: 'with mom dad', lunch: 'with at tomorrow', dinner: 'with at tonight',
  breakfast: 'with at tomorrow', brunch: 'with at Sunday', coffee: 'with at chat', hw: 'due', homework: 'due for',
  assignment: 'due for', paper: 'due for', essay: 'due for', project: 'due meeting proposal',
  presentation: 'on for due', doctor: 'appointment at', dentist: 'appointment at', hair: 'appointment cut',
  team: 'meeting practice dinner', club: 'meeting at practice', book: 'club', career: 'fair', job: 'interview fair',
  info: 'session', birthday: 'party dinner', go: 'to', going: 'to', have: 'to a', need: 'to', want: 'to', pick: 'up',
  sign: 'up', turn: 'in', hand: 'in', check: 'in out', work: 'shift on at', i: 'have need am', to: 'the do',
  the: 'library gym morning', a: 'meeting quiz call', my: 'mom dad friend', morning: 'at', afternoon: 'at',
  evening: 'at', night: 'at out', noon: 'with at', am: 'to on at', pm: 'to on at',
};
for (const day of WEEKDAYS) {
  const lw = day.toLowerCase();
  for (const key of [lw, lw.slice(0, 3)]) BIGRAMS[key] = 'at morning night';
}
Object.assign(BIGRAMS, { tue: BIGRAMS.tuesday, tues: BIGRAMS.tuesday, thu: BIGRAMS.thursday, thur: BIGRAMS.thursday, thurs: BIGRAMS.thursday });

// ---------- Lexicon ----------

/** Splits free text into word tokens; null marks a break (numbers, times, symbols). */
function tokens(text: string): (string | null)[] {
  return text.split(/\s+/).filter(Boolean).map((raw) => {
    const t = raw.replace(/’/g, "'").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    return t.length >= 2 && /\p{L}/u.test(t) && !/^\d/.test(t) ? t : null;
  });
}

/**
 * How an own word should display: its own casing, unless it is a built-in word whose capital may only mark the start
 * of a phrase (`proper` is false).
 */
function ownCasing(word: string, current: string | undefined, proper: boolean): string | undefined {
  const lw = word.toLowerCase();
  if (!proper && getBase().rank.has(lw) && !/\p{Lu}/u.test(word.slice(1))) return current;
  if (current && (current !== current.toLowerCase() || word === lw)) return current;
  return word === lw ? undefined : word;
}

function loadKept(): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(KEPT_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((w): w is string => typeof w === 'string') : [];
  } catch {
    return [];
  }
}

function insertSorted(list: string[], w: string): void {
  list.splice(lowerBound(list, w), 0, w);
}

function addOwn(lex: Lexicon, word: string, rank: number, proper: boolean): void {
  const lw = word.toLowerCase();
  const casing = ownCasing(word, lex.ownDisplay.get(lw), proper);
  if (casing) lex.ownDisplay.set(lw, casing);
  if (lex.own.has(lw)) return;
  lex.own.add(lw);
  lex.ownRank.set(lw, rank);
  insertSorted(lex.ownSorted, lw);
  lex.ownEntries.push(toEntry(lw));
}

/** Build once per sheet; `own` is free text (class names, past event titles) split into words here. */
export function makeLexicon(own: string[]): Lexicon {
  getBase();
  const lex: Lexicon = { own: new Set(), ownRank: new Map(), ownDisplay: new Map(), ownSorted: [], ownEntries: [], learned: new Map(), starters: [], odds: new Map() };
  const counts = new Map<string, { word: string; n: number }>();
  const pairs = new Map<string, Map<string, { word: string; n: number }>>();
  const starts = new Map<string, { word: string; n: number }>();
  const bump = (map: Map<string, { word: string; n: number }>, word: string) => {
    const lw = word.toLowerCase();
    const hit = map.get(lw);
    if (hit) hit.n++;
    else map.set(lw, { word, n: 1 });
  };
  for (const text of own) {
    const toks = tokens(text);
    if (toks[0]) bump(starts, toks[0]);
    toks.forEach((t, i) => {
      if (!t) return;
      bump(counts, t);
      const lw = t.toLowerCase();
      // A capital mid-phrase or on a one-word entry ("Statics") marks a proper name; at a phrase start it may not.
      const casing = ownCasing(t, lex.ownDisplay.get(lw), i > 0 || toks.length === 1);
      if (casing) lex.ownDisplay.set(lw, casing);
      const next = toks[i + 1];
      if (next) {
        let m = pairs.get(lw);
        if (!m) pairs.set(lw, (m = new Map()));
        bump(m, next);
      }
    });
  }
  const byCount = (m: Map<string, { word: string; n: number }>) => [...m.values()].sort((a, b) => b.n - a.n);
  byCount(counts).forEach(({ word }, i) => addOwn(lex, word, OWN_RANK + i, false));
  loadKept().forEach((w, i) => addOwn(lex, w, KEPT_RANK + i, true));
  for (const [prev, m] of pairs) lex.learned.set(prev, byCount(m).slice(0, 3).map(({ word }) => displayOf(lex, word.toLowerCase())));
  lex.starters = byCount(starts).slice(0, 3).map(({ word }) => matchCase('A', displayOf(lex, word.toLowerCase())));
  return lex;
}

const rankOf = (lex: Lexicon, lw: string) => lex.ownRank.get(lw) ?? getBase().rank.get(lw) ?? Infinity;
const displayOf = (lex: Lexicon, lw: string) => lex.ownDisplay.get(lw) ?? getBase().display.get(lw) ?? lw;
const isKnown = (lex: Lexicon, lw: string) => lex.own.has(lw) || getBase().rank.has(lw);
/** Frequency penalty added to an edit cost: 0 for own words, about 1 for the rarest built-in words. */
const penalty = (rank: number) => (rank < KEPT_RANK ? 0 : rank < 0 ? 0.05 : 0.3 * Math.log10(rank + 1));

/** `candidate` in the typed word's case pattern ("Mon" → "Monday", "MON" → "MONDAY"). */
function matchCase(typed: string, candidate: string): string {
  if (typed.length > 1 && typed === typed.toUpperCase() && typed !== typed.toLowerCase()) return candidate.toUpperCase();
  if (/^\p{Lu}/u.test(typed)) return candidate[0].toUpperCase() + candidate.slice(1);
  return candidate;
}

function isSentenceStart(prev: string | undefined): boolean {
  const p = prev?.trim() ?? '';
  return !p || /[.!?]["')\]]*$/.test(p);
}

const normalize = (w: string) => w.replace(/’/g, "'");

// ---------- Prefix lookups ----------

function lowerBound(list: string[], key: string): number {
  let lo = 0, hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < key) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** The likeliest known words starting with `prefix` (itself included), lowercased, best first. */
function completions(lex: Lexicon, prefix: string, limit: number): string[] {
  const top: { w: string; r: number }[] = [];
  const consider = (w: string) => {
    const r = rankOf(lex, w);
    if (top.length === limit && r >= top[limit - 1].r) return;
    if (top.some((t) => t.w === w)) return;
    let i = top.length;
    while (i > 0 && top[i - 1].r > r) i--;
    top.splice(i, 0, { w, r });
    if (top.length > limit) top.pop();
  };
  for (const list of [lex.ownSorted, getBase().sorted]) {
    for (let i = lowerBound(list, prefix); i < list.length && list[i].startsWith(prefix); i++) consider(list[i]);
  }
  return top.map((t) => t.w);
}

// ---------- Typo distance ----------

/** A word with its char codes and letter mask, for fast distance checks. */
type Entry = { w: string; c: Uint16Array; mask: number };

const bit = (code: number) => (code >= 97 && code <= 122 ? 1 << (code - 97) : 1 << 26);

function toEntry(w: string): Entry {
  const c = new Uint16Array(w.length);
  let mask = 0;
  for (let i = 0; i < w.length; i++) mask |= bit((c[i] = w.charCodeAt(i)));
  return { w, c, mask };
}

function bits(x: number): number {
  let n = 0;
  for (; x; n++) x &= x - 1;
  return n;
}

const rowA = new Float64Array(32), rowB = new Float64Array(32), rowC = new Float64Array(32);
let fullCost = 0;
let prefixCost = 0;

/**
 * Weighted Damerau-Levenshtein from typed `s` to the first `m` letters of candidate `t`: adjacent-key slips and swaps
 * cost 0.5, doubled letters 0.5, a stray neighbor key 0.75, anything else 1, plus FIRST for changing the first letter
 * (people rarely miss it). Sets fullCost, and prefixCost (`s` against any prefix of those letters); both are Infinity
 * once every path costs more than `cap`.
 */
function distance(s: Uint16Array, t: Uint16Array, m: number, del: Float64Array, cap: number): void {
  const n = s.length;
  let prev2 = rowA, prev = rowB, cur = rowC;
  let prevMin = 0;
  prev[0] = 0;
  for (let j = 1; j <= m; j++) prev[j] = prev[j - 1] + (j === 1 ? 1 + FIRST : t[j - 1] === t[j - 2] ? 0.5 : 1);
  for (let i = 1; i <= n; i++) {
    const a = s[i - 1];
    const d = del[i - 1];
    cur[0] = prev[0] + d;
    let rowMin = cur[0];
    for (let j = 1; j <= m; j++) {
      const b = t[j - 1];
      let v = prev[j - 1] + (a === b ? 0 : (adjacent(a, b) ? 0.5 : 1) + (i === 1 && j === 1 ? FIRST : 0));
      if (prev[j] + d < v) v = prev[j] + d;
      const ins = cur[j - 1] + (j === 1 ? 1 + FIRST : b === t[j - 2] ? 0.5 : 1);
      if (ins < v) v = ins;
      if (i > 1 && j > 1 && a === t[j - 2] && s[i - 2] === b && a !== b && prev2[j - 2] + 0.5 < v) v = prev2[j - 2] + 0.5;
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    // A swap can still reach the next row from the previous one for 0.5.
    if (rowMin > cap && prevMin + 0.5 > cap) { fullCost = prefixCost = Infinity; return; }
    prevMin = rowMin;
    const tmp = prev2; prev2 = prev; prev = cur; cur = tmp;
  }
  fullCost = prev[m];
  prefixCost = Infinity;
  for (let j = n - 1; j <= m; j++) if (j >= 0 && prev[j] < prefixCost) prefixCost = prev[j];
}

/** A known word near the typed one: `full` against the whole word, `pre` against its start (Infinity if unchecked). */
type Candidate = { w: string; full: number; pre: number; bonus: number };

/**
 * Known words within `cap` of `lw` (lowercased). With `prefixes`, also words whose start is close ("homew" →
 * "homework"). Only words sharing the first letter, a neighbor of it, or the second letter are checked, and a
 * letter-set bound skips most of those before any distance is computed.
 */
function fuzzy(lex: Lexicon, lw: string, prev: string | undefined, prefixes: boolean, cap: number): Candidate[] {
  const typed = toEntry(lw);
  const s = typed.c;
  const n = s.length;
  const del = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    del[i] = i > 0 && s[i] === s[i - 1] ? 0.5 : adjacent(s[i], s[i - 1]) || adjacent(s[i], s[i + 1]) ? 0.75 : 1;
    if (i === 0) del[i] += FIRST;
  }
  const context = new Set(predictions(lex, prev).map((w) => w.toLowerCase()));
  const firsts = new Set([lw[0], ...(ADJ_KEYS.get(lw[0]) ?? ''), lw[1] ?? lw[0]]);
  const out: Candidate[] = [];
  const check = (e: Entry) => {
    const m = e.c.length;
    const whole = Math.abs(m - n) * 0.5 <= cap && Math.abs(m - n) <= 2
      && 0.5 * Math.max(bits(typed.mask & ~e.mask), bits(e.mask & ~typed.mask)) <= cap;
    let pre = false;
    let cols = m;
    if (prefixes && n >= 3 && m > n) {
      cols = Math.min(m, n + 2);
      let pmask = 0;
      for (let j = 0; j < cols; j++) pmask |= bit(e.c[j]);
      pre = 0.5 * bits(typed.mask & ~pmask) <= cap;
    }
    if (!whole && !pre) return;
    distance(s, e.c, whole ? m : cols, del, cap);
    const full = whole ? fullCost : Infinity;
    const start = pre ? prefixCost + 0.1 : Infinity;
    if (full > cap && start > cap) return;
    out.push({ w: e.w, full, pre: start, bonus: context.has(e.w) ? 0.2 : 0 });
  };
  for (const e of lex.ownEntries) if (firsts.has(e.w[0])) check(e);
  const byFirst = getBase().byFirst;
  for (const f of firsts) for (const e of byFirst.get(f) ?? []) if (!lex.own.has(e.w)) check(e);
  return out;
}

const scoreOf = (lex: Lexicon, c: Candidate, cost: number) => cost + penalty(rankOf(lex, c.w)) - c.bonus;
/** The most an autocorrection may cost: a single slip for short words, one edit for longer ones. */
const fixLimit = (lw: string) => (lw.length >= 5 ? 1 : 0.5);

/** The candidate to autocorrect to: cheap enough and clearly ahead of the runner-up. */
function pickFix(lex: Lexicon, lw: string, cands: Candidate[]): string | null {
  let best: Candidate | null = null, bestScore = Infinity, nextScore = Infinity;
  const cap = fixLimit(lw) + MARGIN;
  for (const c of cands) {
    if (c.full > cap) continue;
    const sc = scoreOf(lex, c, c.full);
    if (sc < bestScore) { nextScore = bestScore; bestScore = sc; best = c; }
    else if (sc < nextScore) nextScore = sc;
  }
  if (!best || best.full > fixLimit(lw) || nextScore - bestScore < MARGIN) return null;
  // A short start of a real word is more likely unfinished than mistyped when the fix would change its first two
  // letters ("hom" stays for home, not him; "thr" still becomes the).
  if (lw.length <= 3 && best.w.slice(0, 2).toLowerCase() !== lw.slice(0, 2) && completions(lex, lw, 1).length) return null;
  return best.w;
}

// ---------- Public API ----------

/** Next-word guesses after `prev`: the user's own phrases first, then the built-in pairs. */
function predictions(lex: Lexicon, prev: string | undefined): string[] {
  if (prev === undefined || !prev.trim()) return [...lex.starters];
  const p = normalize(prev).trim().toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '');
  if (!p) return [];
  let builtIn: string[];
  if (/^\d{1,2}$/.test(p)) builtIn = ['pm', 'am', 'to'];
  else if (/^\d{1,2}(:\d\d)?(-\d{1,2}(:\d\d)?)?(am|pm)$/.test(p)) builtIn = ['on', 'at', 'tomorrow'];
  else if (p === 'on') {
    const today = new Date().getDay();
    builtIn = [1, 2, 3].map((d) => WEEKDAYS[(today + d) % 7]);
  } else builtIn = BIGRAMS[p]?.split(' ') ?? [];
  const out: string[] = [];
  for (const w of [...(lex.learned.get(p) ?? []), ...builtIn]) {
    if (out.length < 3 && !out.some((o) => o.toLowerCase() === w.toLowerCase())) out.push(w);
  }
  return out;
}

/** The suggestion-bar edit cost limit for a typo fix. */
const shownLimit = (lw: string) => (lw.length <= 2 ? 0.5 : lw.length === 3 ? 1 : 1.5);

/**
 * Autocorrect's answer before any typo search: the fix or null when the rules decide, or 'search' for an unknown
 * plain word worth looking up.
 */
function ruleFix(lex: Lexicon, w: string, prev: string | undefined): string | null | 'search' {
  if (w === 'i') return 'I';
  if (w.length < 2 || w.length > 20 || !/^[A-Za-z']+$/.test(w) || /[A-Z]/.test(w.slice(1))) return null;
  const lw = w.toLowerCase();
  if (lex.own.has(lw)) return null;
  const start = isSentenceStart(prev);
  const contraction = CONTRACTIONS[lw] ?? (start ? START_CONTRACTIONS[lw] : undefined);
  if (contraction) return matchCase(w, contraction);
  // Plurals and singulars of known words ("noodles", "tryout") are words too.
  const plural = /[^s]s$/.test(lw) && isKnown(lex, lw.slice(0, -1));
  if (isKnown(lex, lw) || plural || (!lw.endsWith('s') && isKnown(lex, `${lw}s`))) {
    const proper = getBase().display.get(lw);
    return w === lw && proper && PROPER_FIX.has(lw) ? proper : null;
  }
  // A capitalized unknown word mid-sentence is probably a name or place; the start of an own word, an abbreviation.
  if (!start && w !== lw) return null;
  const i = lowerBound(lex.ownSorted, lw);
  if (i < lex.ownSorted.length && lex.ownSorted[i].startsWith(lw)) return null;
  return 'search';
}

/**
 * Up to 3 words for the suggestion bar, best first, in the typed word's case pattern ("Mon" → "Monday").
 * With an empty `word`, next-word predictions after `prev` (may be empty). Never the literal typed text, which the
 * keyboard shows on its own. Own-word completions come first, then the autocorrect pick, then other completions
 * and typo fixes.
 */
export function suggest(lex: Lexicon, word: string, prev?: string): string[] {
  const w = normalize(word);
  if (!w) return predictions(lex, prev);
  const lw = w.toLowerCase();
  const out: string[] = [];
  const seen = new Set<string>([w]);
  const push = (s: string) => {
    if (out.length < 3 && !seen.has(s)) { seen.add(s); out.push(s); }
  };
  const comps = completions(lex, lw, 5);
  const shown = (c: string) => matchCase(w, displayOf(lex, c));
  const rule = ruleFix(lex, w, prev);
  let fix = rule === 'search' ? null : rule;
  let fixes: string[] = [];
  if (/^[a-z']{2,20}$/.test(lw) && !isKnown(lex, lw)) {
    const limit = comps.length ? 0.5 : shownLimit(lw);
    const cands = fuzzy(lex, lw, prev, true, Math.max(limit, rule === 'search' ? fixLimit(lw) + MARGIN : 0));
    if (rule === 'search') {
      const pick = pickFix(lex, lw, cands);
      if (pick) fix = shown(pick);
    }
    fixes = cands
      .map((c) => ({ w: c.w, score: scoreOf(lex, c, Math.min(c.full, c.pre)), cost: Math.min(c.full, c.pre) }))
      .filter((c) => c.cost <= limit)
      .sort((a, b) => a.score - b.score)
      .slice(0, 3)
      .map((c) => shown(c.w));
  }
  for (const c of comps) if (rankOf(lex, c) < 0) push(shown(c));
  if (fix) push(fix);
  if (comps.length) push(shown(comps[0]));
  if (fixes.length) push(fixes[0]);
  for (const c of [...comps.slice(1).map(shown), ...fixes.slice(1)]) push(c);
  return out;
}

/**
 * The likely fix for a typed word, offered in the suggestion bar (never applied by itself), or null. Conservative: never
 * touches the user's own words, numbers, times ("3pm", "11:59pm"), course codes ("CS3500") or words with capitals inside.
 */
export function autocorrect(lex: Lexicon, word: string, prev?: string): string | null {
  const w = normalize(word);
  const rule = ruleFix(lex, w, prev);
  if (rule !== 'search') return rule;
  const lw = w.toLowerCase();
  const pick = pickFix(lex, lw, fuzzy(lex, lw, prev, false, fixLimit(lw) + MARGIN));
  return pick ? matchCase(w, displayOf(lex, pick)) : null;
}

/** Treat a word as known on this device: never suggest a fix for it again. (Words kept before autocorrect was turned off still load.) */
export function keep(lex: Lexicon, word: string): void {
  const w = normalize(word).replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '');
  if (!w) return;
  const lw = w.toLowerCase();
  addOwn(lex, w, Math.min(KEPT_RANK + lex.own.size, -1), true);
  lex.odds.clear();
  try {
    const kept = loadKept().filter((k) => k.toLowerCase() !== lw);
    kept.push(w);
    globalThis.localStorage?.setItem(KEPT_KEY, JSON.stringify(kept.slice(-KEPT_MAX)));
  } catch {
    // Storage full or unavailable: the word is still kept for this sheet.
  }
}

/**
 * How likely each next letter (a–z) is after `prefix`, the word typed so far (lowercased), as weights that sum to 1;
 * empty when nothing is known. The keyboard grows likely keys' invisible hit areas with these.
 */
export function nextLetterOdds(lex: Lexicon, prefix: string): Map<string, number> {
  const p = normalize(prefix).toLowerCase();
  const cached = lex.odds.get(p);
  if (cached) return cached;
  const b = getBase();
  const sums = new Map<string, number>();
  let total = 0;
  const add = (w: string, weight: number) => {
    const c = w[p.length];
    if (c === undefined || c < 'a' || c > 'z') return;
    sums.set(c, (sums.get(c) ?? 0) + weight);
    total += weight;
  };
  for (let i = lowerBound(lex.ownSorted, p); i < lex.ownSorted.length && lex.ownSorted[i].startsWith(p); i++) add(lex.ownSorted[i], OWN_WEIGHT);
  for (let i = lowerBound(b.sorted, p); i < b.sorted.length && b.sorted[i].startsWith(p); i++) {
    if (!lex.own.has(b.sorted[i])) add(b.sorted[i], b.weight[i]);
  }
  const odds = new Map<string, number>();
  for (const [c, s] of sums) odds.set(c, s / total);
  if (lex.odds.size > 2000) lex.odds.clear();
  lex.odds.set(p, odds);
  return odds;
}
