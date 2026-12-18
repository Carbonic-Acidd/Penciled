// Forgiving word matching for quick add: dictated or typed sentences have typos ("differnetial", "calss"),
// shortenings ("diff eq", "prob", "hw") and loose numbering ("#4" vs "4").

/** Optimal-string-alignment distance: an insertion, deletion, substitution or swap of two neighbours each costs 1. */
export function editDistance(a: string, b: string): number {
  const rows: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) rows[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
    }
  }
  return rows[a.length][b.length];
}

/**
 * True when `said` reads as a typo of `word`: same first letter, at most 1 edit for words of 5–7 letters and 2 from 8.
 * Shorter words count only as a 5-letter word missing a letter, so "lab"/"lap" or "quiz"/"quit" stay different.
 */
export function isTypo(said: string, word: string): boolean {
  const shorter = Math.min(said.length, word.length);
  // A 4-letter word may be a 5-letter one missing a letter ("esay"), never another 4-letter word ("quit" for "quiz").
  const budget = shorter >= 8 ? 2 : shorter >= 5 || (shorter === 4 && Math.max(said.length, word.length) >= 5) ? 1 : 0;
  if (!budget || said[0] !== word[0] || Math.abs(said.length - word.length) > budget) return false;
  return editDistance(said, word) <= budget;
}

/** Common shortenings, each with the full words it stands for. */
const SHORT_FOR: Record<string, string[]> = {
  hw: ['homework', 'assignment'], hws: ['homework', 'homeworks', 'assignments'], hmwk: ['homework'], hwk: ['homework'],
  pset: ['problem', 'set'], psets: ['problem', 'sets'], ps: ['problem', 'set'],
  prob: ['problem'], probs: ['problems'], eq: ['equation', 'equations'], eqs: ['equations'], eqn: ['equation'], eqns: ['equations'],
  diff: ['differential'], diffeq: ['differential', 'equations'], lin: ['linear'], alg: ['algebra'], linalg: ['linear', 'algebra'],
  calc: ['calculus'], chem: ['chemistry'], bio: ['biology'], phys: ['physics'], psych: ['psychology'], econ: ['economics'],
  stats: ['statistics'], stat: ['statistics'], comp: ['computer'], sci: ['science'], eng: ['engineering', 'english'], engr: ['engineering'],
  lab: ['laboratory'], lec: ['lecture'], rec: ['recitation'], proj: ['project'], pres: ['presentation'], prez: ['presentation'],
  mid: ['midterm'], mt: ['midterm'], hist: ['history'], lit: ['literature'], philo: ['philosophy'], phil: ['philosophy'],
  intro: ['introduction'], dept: ['department'], mtg: ['meeting'], appt: ['appointment'], hr: ['hour'], wk: ['week'],
  // Student nicknames for classes.
  fundies: ['fundamentals'], fundy: ['fundamentals'], orgo: ['organic'], ochem: ['organic', 'chemistry'], gchem: ['general', 'chemistry'],
  compsci: ['computer', 'science'], cs: ['computer', 'science'], ds: ['data', 'science'], pchem: ['physical', 'chemistry'],
  grp: ['group'], rev: ['review'], bday: ['birthday'], bdays: ['birthday', 'birthdays'], sesh: ['session'], prac: ['practice', 'practicum'],
  // Words for the same piece of work.
  paper: ['essay'], essay: ['paper'],
};

/** Shortenings and nicknames of `word` ("psych" for "psychology"). */
export function shorteningsOf(word: string): string[] {
  return Object.keys(SHORT_FOR).filter((k) => SHORT_FOR[k].includes(word));
}

/** True when `said` is a known shortening of `word` ("phys" → "physics", "hw" → "homework"). */
export function isShortFor(said: string, word: string): boolean {
  return SHORT_FOR[said]?.includes(word) ?? false;
}

/** Lowercase letter runs and number runs: "HW#4" → ["hw", "4"], "Object-Oriented" → ["object", "oriented"]. */
export function tokens(text: string): string[] {
  return text.toLowerCase().match(/\p{L}+|\p{N}+/gu) ?? [];
}

const isNumber = (w: string) => /^\p{N}+$/u.test(w);

/**
 * How well one said word stands for one word of an item's title, 0–1: same word 1, a known shortening 0.9,
 * a prefix of 3+ letters ("prob" → "problem") 0.8, a typo 0.75. Numbers only match the same number.
 */
export function wordSimilarity(said: string, word: string): number {
  if (said === word) return 1;
  if (isNumber(said) || isNumber(word)) return isNumber(said) && isNumber(word) && Number(said) === Number(word) ? 1 : 0;
  if (SHORT_FOR[said]?.includes(word) || SHORT_FOR[word]?.includes(said)) return 0.9;
  if (said.length >= 3 && word.startsWith(said)) return 0.8;
  if (word.length >= 4 && said.startsWith(word) && said.length - word.length <= 2) return 0.8; // "problems" for "problem"
  if (word.length === 3 && said === `${word}s`) return 0.8; // "dads" for "Dad's"
  if (isTypo(said, word)) return 0.75;
  if (sameStem(said, word)) return 0.75;
  return 0;
}

/** Two forms of one word: a shared start of 5+ letters covering 70% of the shorter ("therapist"/"therapy"). */
export function sameStem(a: string, b: string): boolean {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n >= 5 && n >= 0.7 * Math.min(a.length, b.length);
}

/** Words that say what kind of thing it is rather than which one: they help a match but never make one alone. */
export const WEAK_WORDS = new Set([
  'homework', 'hw', 'assignment', 'assignments', 'quiz', 'exam', 'test', 'midterm', 'project', 'class', 'lecture', 'lab',
  'recitation', 'meeting', 'due', 'session', 'work',
]);
/** Filler nouns that may be said without being in the title ("dentist appointment" for "Dentist"). */
export const NEUTRAL_WORDS = new Set([
  ...WEAK_WORDS, 'appointment', 'appointments', 'appt', 'visit', 'thing', 'event', 'one', 'today', 'hws', 'hmwk', 'hwk', 'lec', 'rec',
  'class', 'classes', 'calss', 'course', 'lesson', 'practice', 'assignments', 'homeworks', 'reading', 'stuff', 'plans', 'plan',
]);
/** Words many unrelated event names share ("Club soccer", "Climbing club"): a match on these alone is weak. */
export const GENERIC_EVENT_WORDS = new Set([
  'club', 'meeting', 'meetup', 'session', 'practice', 'group', 'night', 'party', 'team', 'game', 'call', 'day', 'time', 'event',
  'review', 'study', 'class', 'lesson', 'hours', 'hour', 'meet', 'social', 'show', 'trip', 'dinner', 'lunch', 'breakfast', 'coffee',
]);
/** Subject shortenings and nicknames ("bio", "chem", "orgo"): said alone they name a class, if the user has one. */
export const SUBJECT_WORDS = new Set([
  'bio', 'biol', 'chem', 'orgo', 'ochem', 'gchem', 'pchem', 'phys', 'physics', 'psych', 'psyc', 'econ', 'hist', 'calc', 'math',
  'stats', 'stat', 'cs', 'compsci', 'phil', 'philo', 'lit', 'engl', 'french', 'spanish', 'geo', 'geol', 'astro', 'anthro',
  'socio', 'poli', 'polisci', 'govt', 'acct', 'mktg', 'mech', 'thermo', 'fundies', 'linalg', 'diffeq',
]);
/** Words that never identify anything. */
export const STOP_WORDS = new Set(['the', 'a', 'an', 'and', 'with', 'for', 'to', 'of', 'on', 'in', 'at', 'my', 'our', 'this', 'that', 'is', 'it']);

export type TitleMatch = {
  /** Sum of the best similarity of each title word (weak words count half). */
  score: number;
  /** Title words (not weak, not numbers) that a said word matched. */
  strong: number;
  /** Every non-weak title word was matched. */
  covered: boolean;
  /** Both name a number and none agree ("hw 3" vs "HW 4"). */
  numberClash: boolean;
  /** Said words (not weak, not numbers) the title doesn't account for. */
  extra: string[];
  /** Kind words of the title ("Homework" in "Homework 9", "Midterm" in "Midterm 2") that were said. */
  weakMatched: number;
  /** Title words a said word matched. */
  matched: string[];
  /** Said words (kind words and numbers included) that matched no title word. */
  unused: string[];
};

/** Compare what was said with an item's title, word by word (each said word used once). */
export function matchTitle(saidWords: string[], title: string): TitleMatch {
  const said = saidWords.filter((w) => !STOP_WORDS.has(w));
  let words = [...new Set(tokens(title).filter((w) => !STOP_WORDS.has(w)))];
  // One word said as two or two said as one: "hair cut" for "Haircut", "haircut" for "Hair cut".
  for (let i = 0; i + 1 < said.length; i++) {
    const joined = said[i] + said[i + 1];
    if (!words.includes(said[i]) && !words.includes(said[i + 1]) && words.some((w) => w === joined || isTypo(joined, w))) {
      said.splice(i, 2, words.find((w) => w === joined || isTypo(joined, w))!);
    }
  }
  for (let j = 0; j + 1 < words.length; j++) {
    const joined = words[j] + words[j + 1];
    if (said.includes(joined)) words = [...words.slice(0, j), joined, ...words.slice(j + 2)];
  }
  const used = new Set<number>();
  let score = 0;
  let strong = 0;
  let unmatched = 0;
  let weakMatched = 0;
  const matched: string[] = [];
  for (const word of words) {
    let best = 0;
    let bestIndex = -1;
    said.forEach((s, i) => {
      if (used.has(i)) return;
      const sim = wordSimilarity(s, word);
      if (sim > best) [best, bestIndex] = [sim, i];
    });
    if (bestIndex >= 0) used.add(bestIndex);
    const weak = WEAK_WORDS.has(word);
    score += weak ? best / 2 : best;
    if (best) matched.push(word);
    if (best && !weak && !isNumber(word)) strong++;
    if (best >= 0.75 && weak) weakMatched++;
    if (!best && !weak) unmatched++;
  }
  const saidNumbers = said.filter(isNumber).map(Number);
  const titleNumbers = words.filter(isNumber).map(Number);
  const numberClash = saidNumbers.length > 0 && titleNumbers.length > 0 && !saidNumbers.some((n) => titleNumbers.includes(n));
  const unused = said.filter((_w, i) => !used.has(i));
  const extra = unused.filter((w) => !WEAK_WORDS.has(w) && !isNumber(w));
  return { score, strong, covered: words.length > 0 && unmatched === 0, numberClash, extra, weakMatched, matched, unused };
}
