import { isTypo } from '../../shared/typo.js';
import { isShortFor, shorteningsOf, tokens } from './fuzzy.js';

const GENERIC_WORDS = new Set(['intro', 'introduction', 'first', 'year', 'design', 'object', 'oriented', 'fundamentals', 'principles', 'class', 'course', 'section']);
/** Name words an acronym skips ("Differential Equations and Linear Algebra" → DELA). */
const NAME_STOP = new Set(['and', 'to', 'of', 'the', 'in', 'for', 'a', 'an', 'with', 'i', 'ii', 'iii', 'iv']);
/** Said words that are never part of a class name, so a typo can't turn them into one ("cancel" vs "Cancer Biology"). */
const COMMAND_WORDS = new Set([
  'cancel', 'canceled', 'cancelled', 'cancle', 'canceling', 'cancelling', 'finished', 'finish', 'completed', 'complete', 'submitted',
  'skipped', 'skipping', 'marked', 'class', 'classes', 'lecture', 'lectures', 'today', 'tomorrow', 'tonight', 'monday', 'tuesday',
  'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'homework', 'assignment', 'quizzes', 'project', 'midterm', 'meeting',
  'mark', 'done', 'skip', 'with', 'this', 'that', 'from', 'have', 'next', 'last', 'will', 'been', 'were', 'what', 'when', 'your',
  'they', 'them', 'then', 'than', 'just', 'only', 'also', 'into', 'over', 'some', 'more', 'make', 'like', 'time', 'week', 'days',
]);
/** Halves of a two-word nickname ("diff eq", "lin alg"): alone they name nothing ("diff homework"). */
const HALF_NAMES = new Set(['diff', 'lin', 'alg', 'eq', 'eqs', 'comp', 'sci', 'intro', 'intr', 'fund', 'prin', 'gen']);
/** Short everyday words that must never read as an acronym. */
const COMMON = new Set('the and for you are was not but all any can had her his one our out day get has him how man new now old see two way who did its let put say she too use got off due set lab'.split(' '));

/** Course-code subjects that are also everyday words, so never read as the subject alone ("me", "art" is fine). */
const COMMON_SUBJECTS = new Set(['me', 'is', 'it', 'in', 'on', 'at', 'an', 'as', 'us', 'or', 'so', 'do', 'go', 'no', 'up', 'am', 'pm', 'hi', 'my', 'we']);

/**
 * How strongly a sentence names a class, 0 for not at all. The best of:
 * course code ("CS 3500", "cs3500") 100; two or more name words abbreviated in a row ("diff eq", "differnetial
 * equations") or squashed ("diffeq") 10; an acronym ("OOD") 9; the code's subject alone ("econ", "chem") 6; a
 * distinctive name word ("Physics") 5; a shortened or nicknamed name word ("phys", "fundies") 4.5; part of a long
 * name word ("econ" in "Macroeconomics") 4.2; a typo of a name word ("Phsyics") 4. Each adds the share of the name
 * covered, and generic name words said too ("fundamentals of cs") add 0.3 each, so the fuller match wins.
 */
export function classMatchScore(text: string, name: string): number {
  const squashed = text.toLowerCase().replace(/\s+/g, '');
  const code = name.match(/^([A-Za-z]{2,5})\s*(\d{4})/);
  if (code && squashed.includes(`${code[1]}${code[2]}`.toLowerCase())) return 100;
  // "calc 3" is not Calculus 2.
  if (classNumbers(text, name).clash) return 0;

  const said = tokens(text).filter((w) => /\p{L}/u.test(w));
  // The course code's letters ("CS") aren't a name word.
  const nameWords = tokens(code ? name.slice(code[0].length) : name).filter((w) => /\p{L}/u.test(w));
  const meaningful = nameWords.filter((w) => !NAME_STOP.has(w));
  const share = (n: number) => (meaningful.length ? Math.min(n, meaningful.length) / meaningful.length : 0);
  const fuzzyStart = (w: string, n: string) => n.startsWith(w) || isShortFor(w, n) || (!COMMAND_WORDS.has(w) && isTypo(w, n));
  const usable = (w: string) => !COMMAND_WORDS.has(w) && !COMMON.has(w);
  const tiers: number[] = [0];

  // Two words so one shared word ("Design club") never counts as an abbreviation. A short second name word
  // ("Introduction to") doesn't count, so "intro to programming" matches by "programming".
  let run = 0;
  said.forEach((w, i) => {
    const next = said[i + 1];
    if (w.length < 3 || !next || next.length < 2) return;
    nameWords.forEach((n, j) => {
      const m = nameWords[j + 1];
      if (m && m.length >= 3 && fuzzyStart(w, n) && fuzzyStart(next, m)) {
        // Count how far the run of abbreviated words goes ("diff eq and lin alg").
        let length = 2;
        while (said[i + length] && nameWords[j + length] && fuzzyStart(said[i + length], nameWords[j + length])) length++;
        run = Math.max(run, length);
      }
    });
  });
  // Two name words squashed into one: "diffeq", "linalg", "genchem".
  for (const w of said) {
    if (w.length < 5 || COMMAND_WORDS.has(w)) continue;
    for (let k = 3; k <= w.length - 2; k++) {
      const [a, b] = [w.slice(0, k), w.slice(k)];
      if (nameWords.some((n, j) => nameWords[j + 1]?.length >= 3 && n.startsWith(a) && nameWords[j + 1].startsWith(b))) run = Math.max(run, 2);
    }
  }
  if (run) tiers.push(10 + share(run));

  // An acronym of 3+ name words in a row, or of the whole name ("OOD", "DELA", "FYW").
  const initials = meaningful.map((w) => w[0]).join('');
  const acronym = said.find((w) => w.length >= 3 && !COMMON.has(w) && (meaningful.length >= 3 ? initials.includes(w) : initials === w));
  if (acronym) tiers.push(9 + share(acronym.length));

  // The subject of the course code on its own: "econ" for ECON 1116, "chem" for CHEM 1211.
  const subject = code?.[1].toLowerCase();
  // Its first 3+ letters count the same ("bio" for BIOL, "mus" for MUSC).
  if (subject && !COMMON_SUBJECTS.has(subject) && said.some((w) => w === subject || (w.length >= 3 && subject.startsWith(w) && usable(w) && !NAME_STOP.has(w)))) tiers.push(6);
  // A typo of a 4+ letter subject ("phill" for PHIL).
  else if (subject && subject.length >= 4 && said.some((w) => usable(w) && isSlipOf(w, subject))) tiers.push(5.5);

  const distinctive = meaningful.filter((w) => w.length >= 5 && !GENERIC_WORDS.has(w));
  // Short name words count when said exactly ("data", "film", "jazz", "law"), unless they're everyday words.
  const short = meaningful.filter((w) => w.length >= 3 && w.length <= 4 && !GENERIC_WORDS.has(w) && usable(w) && !/\d/.test(w));
  const exact = [...distinctive, ...short].filter((w) => said.includes(w)).length;
  if (exact) tiers.push(5 + share(exact));
  // One name word shortened: a known shortening or nickname ("phys", "fundies"), or the first 4+ letters of a
  // distinctive word ("thermo"). Nicknames may stand for generic words ("fundies" → Fundamentals).
  const shortened = meaningful.filter((n) =>
    said.some((w) => usable(w) && !HALF_NAMES.has(w) && (isShortFor(w, n) || (distinctive.includes(n) && w.length >= 4 && n.length > w.length && n.startsWith(w)))),
  ).length;
  if (shortened) tiers.push(4.5 + share(shortened));
  // Part of a long name word: "econ" in "Macroeconomics".
  const inside = distinctive.filter((n) => n.length >= 8 && said.some((w) => w.length >= 4 && usable(w) && !HALF_NAMES.has(w) && n.includes(w))).length;
  if (inside) tiers.push(4.2 + share(inside) / 2);
  const typos = distinctive.filter((w) => said.some((s) => !COMMAND_WORDS.has(s) && isTypo(s, w))).length;
  if (typos) tiers.push(4 + share(typos) / 2);
  // A typo of a 5+ letter nickname ("pysch" for psych → Psychology).
  const nicknameTypos = meaningful.filter((n) => shorteningsOf(n).some((k) => k.length >= 5 && said.some((w) => usable(w) && w.length >= 5 && isSlipOf(w, k)))).length;
  if (nicknameTypos) tiers.push(4 + share(nicknameTypos) / 2);

  const best = Math.max(...tiers);
  if (!best) return 0;
  // Generic name words said as well ("fundamentals of cs", "intro to …") tell two otherwise equal classes apart.
  const generic = meaningful.filter((n) => GENERIC_WORDS.has(n) && said.some((w) => w === n || (w.length >= 4 && n.startsWith(w)))).length;
  return best + Math.min(0.9, 0.3 * generic);
}

const ROMAN: Record<string, string> = { ii: '2', iii: '3', iv: '4' };
const numberOf = (w: string) => (/^\d+$/.test(w) ? String(Number(w)) : ROMAN[w]);

/**
 * Numbers said right after a word naming the class: `owned` are part of its name or code ("calc 2", "calc ii",
 * "cs 2500"), as typed, so they aren't read as an item number or a day; `clash` when the name has a different
 * number ("calc 3" for Calculus 2).
 */
export function classNumbers(text: string, name: string): { owned: { word: string; number: string }[]; clash: boolean } {
  const code = name.match(/^([A-Za-z]{2,5})\s*(\d{4})/);
  const subject = code?.[1].toLowerCase();
  const nameWords = tokens(code ? name.slice(code[0].length) : name);
  const numbers = nameWords.map(numberOf).filter(Boolean);
  const letters = nameWords.filter((w) => /\p{L}/u.test(w) && !NAME_STOP.has(w) && !ROMAN[w]);
  const names = (w: string) =>
    w === subject || (!!subject && w.length >= 3 && subject.startsWith(w)) || (!COMMAND_WORDS.has(w) && !COMMON.has(w) && w.length >= 3 && letters.some((n) => n.startsWith(w) || isShortFor(w, n) || isTypo(w, n)));
  const owned: { word: string; number: string }[] = [];
  let clash = false;
  // A word then a number that isn't part of a date or time ("calc 2", not "calc 3/4", "calc 2pm", "calc 2nd").
  const pairs = text.toLowerCase().matchAll(/\b(\p{L}+)(?:[\s#-]+(ii|iii|iv)|[\s#-]*(\d+))\b(?![/:.]\d|\s*(?:st|nd|rd|th|am|pm|a\.m|p\.m)\b)/gu);
  for (const [, word, roman, digits] of pairs) {
    const w = roman ?? digits;
    const n = numberOf(w);
    if (!n || !names(word)) continue;
    if (word === subject && code && n === String(Number(code[2]))) owned.push({ word, number: w });
    else if (numbers.includes(n)) owned.push({ word, number: w });
    // A small number the name lacks or differs from ("calc 3" for Calculus 2, "thermo 2" for Thermodynamics).
    else if (Number(n) <= 9) clash = true;
  }
  return { owned, clash };
}

/** The sentence without the numbers that belong to a class's name ("cancel calc 2 jan 4" → "cancel calc jan 4"). */
export function withoutClassNumbers(text: string, names: string[]): string {
  let out = text;
  for (const name of names) {
    for (const { word, number } of classNumbers(out, name).owned) out = out.replace(new RegExp(`(\\b${word}[\\s#-]*)${number}\\b`, 'i'), '$1');
  }
  return out;
}

/**
 * A slip in a short subject or nickname: a letter missing, doubled or two swapped ("phill", "pysch"), never one
 * replaced ("state" is not stats) or an ending added ("psyche" is not psych).
 */
const isSlipOf = (said: string, short: string) =>
  isTypo(said, short) &&
  (said.length !== short.length || [...said].sort().join('') === [...short].sort().join('')) &&
  !new RegExp(`^${short}(?:s|e|es|y|ed|er|ic)$`).test(said);

/** Every class the sentence could name, best first (score > 0). */
export function rankClasses<T extends { id: string; name: string }>(text: string, classes: T[]): { cls: T; score: number }[] {
  return classes
    .map((cls) => ({ cls, score: classMatchScore(text, cls.name) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
}

/** The class a sentence refers to, if exactly one fits best (a tie, like "cs" for two CS classes, is none). */
export function matchClass<T extends { id: string; name: string }>(text: string, classes: T[]): T | undefined {
  const [first, second] = rankClasses(text, classes);
  return first && (!second || second.score < first.score) ? first.cls : undefined;
}
