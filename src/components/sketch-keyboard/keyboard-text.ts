// The keyboard's editing behavior: pure functions from the field as it is to the field as it should be.

/** The sentence and its selection, read from the field at the moment of a key press (never from React state). */
export type Field = { value: string; start: number; end: number };

const segmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

const JOINS = /^[\p{M}\p{Emoji_Modifier}\u200d]$/u;
const WORD = /^[\p{L}\p{N}\p{M}'’]$/u;
const LETTER_OR_DIGIT = /^[\p{L}\p{N}]$/u;
const SPACE = /^\s$/;
const CLOSERS = new Set([')', ']', '"', '”', "'", '’']);
const PULLED = new Set([',', '.', '!', '?', ':', ';']);
const ABBREVIATIONS = new Set(
  (
    'a.m. p.m. e.g. i.e. vs. dr. mr. ms. mrs. st. prof. jr. sr. ave. rd. mt. approx. dept. ' +
    'jan. feb. mar. apr. jun. jul. aug. sep. sept. oct. nov. dec. mon. tue. tues. wed. thu. thur. thurs. fri. sat. sun.'
  ).split(' '),
);

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff;
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff;
const lenBefore = (v: string, i: number) => (i >= 2 && isLow(v.charCodeAt(i - 1)) && isHigh(v.charCodeAt(i - 2)) ? 2 : 1);
const lenAt = (v: string, i: number) => (isHigh(v.charCodeAt(i)) && isLow(v.charCodeAt(i + 1)) ? 2 : 1);
const charBefore = (v: string, i: number) => v.slice(i - lenBefore(v, i), i);
const charAt = (v: string, i: number) => v.slice(i, i + lenAt(v, i));

/** Steps between user-perceived characters of `v` (graphemes, or code points with their marks as a fallback). */
function graphemes(v: string) {
  const segments = segmenter?.segment(v);
  const joined = (j: number) => JOINS.test(charAt(v, j)) || v[j - 1] === '\u200d';
  return {
    prev(i: number): number {
      if (i <= 0) return 0;
      if (segments) return segments.containing(i - 1)!.index;
      let j = i - lenBefore(v, i);
      while (j > 0 && joined(j)) j -= lenBefore(v, j);
      return j;
    },
    next(i: number): number {
      if (i >= v.length) return v.length;
      if (segments) {
        const s = segments.containing(i)!;
        return s.index + s.segment.length;
      }
      let j = i + lenAt(v, i);
      while (j < v.length && joined(j)) j += lenAt(v, j);
      return j;
    },
  };
}

const collapsed = (value: string, at: number): Field => ({ value, start: at, end: at });
const cut = (f: Field, from: number, to: number): Field => collapsed(f.value.slice(0, from) + f.value.slice(to), from);

/** Replace the selection with text; the caret lands after it. */
export function insert(f: Field, text: string): Field {
  return collapsed(f.value.slice(0, f.start) + text + f.value.slice(f.end), f.start + text.length);
}

/** Delete the selection, or the one character (a whole emoji or surrogate pair) before the caret. */
export function backspace(f: Field): Field {
  if (f.start !== f.end) return cut(f, f.start, f.end);
  return cut(f, graphemes(f.value).prev(f.start), f.start);
}

/**
 * Delete the selection, or the spaces before the caret plus the run before them: a word (letters, digits,
 * apostrophes) or a run of anything else, so "3-4pm" goes "4pm", then "-", then "3", and "..." goes at once.
 */
export function deleteWord(f: Field): Field {
  if (f.start !== f.end) return cut(f, f.start, f.end);
  const v = f.value;
  const g = graphemes(v);
  const kind = (i: number) => {
    const c = charAt(v, g.prev(i));
    return SPACE.test(c) ? 0 : WORD.test(c) ? 1 : 2;
  };
  let from = f.start;
  while (from > 0 && kind(from) === 0) from = g.prev(from);
  const run = from > 0 ? kind(from) : 0;
  while (from > 0 && kind(from) === run) from = g.prev(from);
  return cut(f, from, f.start);
}

/**
 * Collapse the selection and move the caret by `by` characters (whole emoji at a time), clamped to the text.
 * From a selection, the first step collapses it: to its start going left, to its end going right.
 */
export function moveCaret(f: Field, by: number): Field {
  const v = f.value;
  const g = graphemes(v);
  let at = Math.min(v.length, Math.max(0, by < 0 ? f.start : f.end));
  let steps = Math.abs(by) - (f.start !== f.end && by !== 0 ? 1 : 0);
  for (; steps > 0; steps--) {
    const next = by < 0 ? g.prev(at) : g.next(at);
    if (next === at) break;
    at = next;
  }
  return collapsed(v, at);
}

/**
 * Shift should come on by itself: at the very start, after a newline, or after a sentence end and space(s)
 * (". ", "! ", "? ", also with a closing quote or bracket), but not after an abbreviation such as "p.m. ",
 * "Dr. ", "Fri. " or an initial like "J. ".
 */
export function wantsCaps(f: Field): boolean {
  const before = f.value.slice(0, f.start);
  if (/(^|\n)((?:[•☐☒]|\d+\.)\u2002)?\s*$/.test(before)) return true;
  const end = /([.!?])[)\]"'’”]*\s+$/.exec(before);
  if (!end) return false;
  if (end[1] !== '.') return true;
  const token = (before.slice(0, end.index + 1).split(/\s/).pop() ?? '').replace(/^[(["'‘“]+/, '').toLowerCase();
  return !/^\p{L}\.$/u.test(token) && !ABBREVIATIONS.has(token);
}

/** The word being typed just before the caret (letters, digits, apostrophes, not leading ones) and where it starts. */
export function currentWord(f: Field): { word: string; from: number } {
  const v = f.value;
  let from = f.start;
  while (from > 0 && WORD.test(charBefore(v, from))) from -= lenBefore(v, from);
  while (from < f.start && (v[from] === "'" || v[from] === '’')) from++;
  return { word: v.slice(from, f.start), from };
}

/**
 * Put `word` in place of the text from `from` to the caret (through the end of any selection), then a space when
 * `space` is set; if a space already follows, the caret steps past it instead.
 */
export function replaceWord(f: Field, from: number, word: string, space: boolean): Field {
  const start = Math.min(Math.max(0, from), f.start);
  const rest = f.value.slice(f.end);
  const head = f.value.slice(0, start) + word;
  if (!space) return collapsed(head + rest, head.length);
  return collapsed(head + (rest.startsWith(' ') ? '' : ' ') + rest, head.length + 1);
}

/**
 * A second space right after a word (letter or digit, optionally followed by a closing ) ] " ” ' ’) becomes ". "
 * (the space was just typed and is before the caret); null when it doesn't apply.
 */
export function doubleSpacePeriod(f: Field): Field | null {
  const v = f.value;
  const i = f.start;
  if (i !== f.end || i < 3 || v[i - 1] !== ' ' || v[i - 2] !== ' ') return null;
  let j = i - 2;
  while (j > 0 && CLOSERS.has(v[j - 1])) j--;
  if (j === 0 || !LETTER_OR_DIGIT.test(charBefore(v, j))) return null;
  return collapsed(v.slice(0, i - 2) + '. ' + v.slice(i), i);
}

/**
 * Typing punctuation (, . ! ? : ;) right after a single space the keyboard added itself (after a suggestion) pulls
 * the punctuation onto the word and puts the space back after it: "Lunch |" + "," → "Lunch, |". A colon after a
 * digit gets no space, since minutes follow ("at 3 |" + ":" → "at 3:|"). Otherwise a plain insert.
 */
export function punctuate(f: Field, mark: string, afterAutoSpace: boolean): Field {
  const v = f.value;
  const i = f.start;
  if (!afterAutoSpace || !PULLED.has(mark) || i !== f.end || i < 2 || v[i - 1] !== ' ' || SPACE.test(v[i - 2])) {
    return insert(f, mark);
  }
  const head = v.slice(0, i - 1) + mark;
  const rest = v.slice(i);
  if (mark === ':' && /\d/.test(v[i - 2])) return collapsed(head + rest, head.length);
  return collapsed(head + (rest.startsWith(' ') ? '' : ' ') + rest, head.length + 1);
}
