import * as chrono from 'chrono-node';
import { stripTrigger, type QuickAddParse } from '../../shared/quick-add.js';
import { addDays, daysBetween, pad, utcToZoned, weekdayOf } from '../../shared/time.js';
import { editDistance, isTypo } from './fuzzy.js';
import { missingDay } from './missing-day.js';
import { endsAtNoon, readTimeRange, spellOutTwelve } from './time-range.js';
import { hideNames, joinDayAndTime, pinDayPhrases } from './which-day.js';

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, half: 0.5 };

const DURATION = /\bfor\s+(an?\s+hour\s+and\s+a\s+half|half\s+an?\s+hour|an?|one|two|three|four|five|six|\d+(?:\.\d+)?)\s*(hours?|hrs?|h|minutes?|mins?|m)?\b/i;

function parseDuration(text: string): { minutes: number | null; rest: string } {
  const m = text.match(DURATION);
  if (!m) return { minutes: null, rest: text };
  const [whole, amountRaw, unitRaw = 'hours'] = m;
  const amount = amountRaw.toLowerCase();
  let minutes: number;
  if (/hour and a half/.test(amount)) minutes = 90;
  else if (/^half/.test(amount)) minutes = 30;
  else {
    const n = NUMBER_WORDS[amount] ?? Number(amount);
    minutes = /^m/i.test(unitRaw) ? n : n * 60;
  }
  if (!(minutes > 0)) return { minutes: null, rest: text };
  return { minutes: Math.round(minutes), rest: text.replace(whole, ' ') };
}

const COURSEWORK_WORDS: [RegExp, QuickAddParse['kind']][] = [
  [/\b(quiz|quizzes)\b/i, 'quiz'],
  // Before exams, so "final project" is a project.
  [/\b(projects?)\b/i, 'project'],
  [/\b(exam|midterm|final exam|final|tests?)\b/i, 'exam'],
  [/\b(assignments?|homeworks?|hws?|hmwk|hwk|essay|problem sets?|psets?|lab report|paper|worksheet)\b/i, 'assignment'],
];

export function detectKind(text: string): QuickAddParse['kind'] {
  const kind = COURSEWORK_WORDS.find(([re]) => re.test(text))?.[1];
  if (kind) return kind;
  // Long kind words survive a typo ("homwork", "assigment").
  const words = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  return words.some((w) => isTypo(w, 'homework') || isTypo(w, 'assignment')) ? 'assignment' : 'event';
}

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'april', 'august', 'september', 'october', 'november', 'december'];
const VERBS = ['cancel', 'canceled', 'cancelled', 'canceling', 'cancelling', 'finished', 'submitted', 'completed', 'complete', 'turned', 'handed', 'delete', 'remove'];
/** Short forms chrono doesn't read. */
const DAY_ABBREVIATIONS: Record<string, string> = { tues: 'tuesday', weds: 'wednesday', wednes: 'wednesday', thrs: 'thursday', satur: 'saturday' };
const SHORTHAND: Record<string, string> = {
  tmrw: 'tomorrow', tmr: 'tomorrow', tmw: 'tomorrow', tmrow: 'tomorrow', '2moro': 'tomorrow', '2morrow': 'tomorrow', '2mrw': 'tomorrow',
  tomoro: 'tomorrow', tomorow: 'tomorrow', tommorow: 'tomorrow', tommorrow: 'tomorrow', '2day': 'today', tdy: 'today', '2nite': 'tonight',
  '2night': 'tonight', tonite: 'tonight', tn: 'tonight', nxt: 'next', wk: 'week', wknd: 'weekend',
};
const DICTATED_CANCEL =
  /(?<!\b(?:i|we|you|he|she|they|who)\s+)\bcan\s+(?:sell|cell|sel)\b(?=\s+(?:my|the|all|our|every|this|next|class|classes|lecture|today|tomorrow|tonight|sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b)/gi;
/** Real words one or two slips away from a weekday, month or done verb: never "corrected". */
const REAL_WORDS = new Set([
  'competed', 'compete', 'competes', 'completely', 'completion', 'completing', 'completes', 'augusta', 'sundae', 'sundays', 'fished',
  'finishes', 'finisher', 'monde', 'submitter', 'tuned', 'turner', 'turnip', 'turnips', 'turnout', 'handled', 'hander', 'handel',
  'marcher', 'marches', 'frida', 'fridge', 'satyr', 'thursby', 'canceler', 'mayday', 'junebug', 'julie',
]);

/**
 * A slip of the finger rather than another word: a letter missing or extra, or two letters swapped ("wensday",
 * "finsihed", "cnacel"), never one letter replaced ("sundae" stays "sundae", "cancer" stays "cancer").
 */
function isSlip(said: string, word: string, budget?: number): boolean {
  if (said === word || REAL_WORDS.has(said) || said[0] !== word[0]) return false;
  // A done verb is only ever misspelled, not lengthened: "completely" is not "completed".
  if (!budget && said.length > word.length) return false;
  // Day and month names may take two slips from 6 letters ("wensday" for "wednesday").
  const close = budget ? Math.abs(said.length - word.length) <= budget && editDistance(said, word) <= budget : isTypo(said, word);
  if (!close) return false;
  if (said.length !== word.length) return true;
  return [...said].sort().join('') === [...word].sort().join('');
}

/**
 * Spell out misspelled or shortened weekdays and months ("wendsday", "tues", "febuary") and done verbs ("cnacel",
 * "compelted"), so the date parser and the done cues read them. Everything else is left as typed.
 */
export function normalizeWords(text: string): string {
  return normalizeWithOriginals(text).text;
}

/** `normalizeWords`, plus each spelled-out word with what was typed, so a title keeps the user's own words. */
function normalizeWithOriginals(text: string): { text: string; originals: Map<string, string> } {
  const originals = new Map<string, string>();
  const spelled = text.replace(/\d*\p{L}+/gu, (word) => {
    const w = word.toLowerCase();
    let fix: string | undefined = word === 'TN' ? undefined : (SHORTHAND[w] ?? DAY_ABBREVIATIONS[w]);
    if (!fix && w.length >= 5 && ![...WEEKDAYS, ...MONTHS, ...VERBS].includes(w)) {
      fix = [...WEEKDAYS, ...MONTHS].find((c) => isSlip(w, c, w.length >= 6 ? 2 : 1)) ?? VERBS.find((c) => isSlip(w, c));
    }
    if (!fix) return word;
    originals.set(fix, word);
    return fix;
  });
  const normalized = spelled.replace(DICTATED_CANCEL, (said) => {
    originals.set('cancel', said);
    return 'cancel';
  });
  return { text: normalized, originals };
}

// Cancel and its usual typos: cancel(l)ed, cancle(d), canel, cancelling, cancellation. Not "cancer" or "canal".
const CANCEL = /\bcan(?:cel|cle|el|cl)l?(?:s|e?d|ing|ation)?\b/i;
// A class, lecture, practice… "no" counts only before one of these, so "No diff eq class Monday" keeps the class name.
const SESSION = /\b(?:class(?:es)?|clases|calss|clas|lecture|lectures|lab|recitation|seminar|discussion|section|practice|meeting|lesson)\b/i;
const DELETE_WORD = /\b(?:delete|remove)\b/i;
const DELETE_COMMAND =
  /^(?:(?:please|pls|plz|just|also|then|and|ok|okay|hey|can (?:you|u)|could (?:you|u)|go ahead and|actually|i (?:want|need) to|i wanna|don['’]?t|do not|never)[\s,]+)*(?:delete|remove)\b/i;
/** Cues that always mean "mark something done": with no match the answer is "Couldn't find", never an add. */
const CANT_MAKE = /\bcan(?:['’]?t|not)\s+make(?:\s+it)?(?:\s+to)?\b/i;
const STRONG_DONE: RegExp[] = [
  DELETE_COMMAND,
  CANCEL,
  CANT_MAKE,
  /\b(?:finished|done|completed|submitted|turned in|handed in|check(?:ed)? off|cross(?:ed)? off|called off|skipped|did (?:my|the)|not happening|isn'?t happening|won'?t happen)\b/i,
  // "mark statics hw complete", "mark as done my design problem", "mark it as finished"
  /\bmark(?:ed|ing)?\b.*\b(?:done|complete|completed|finished|off)\b/i,
  /\bmark(?:ed|ing)?\s+(?:it\s+|that\s+)?as\b/i,
  new RegExp(`\\bno\\b(?=.*${SESSION.source})`, 'i'),
  /\b(?:don'?t|do not|won'?t|will not|doesn'?t|does not|not)\s+(?:have|having|meet|meeting|happen|happening)\b/i,
  /\b(?:is|are|'s)\s+off\b/i,
  new RegExp(`${SESSION.source}\\s+(?:is\\s+|are\\s+)?off\\b`, 'i'), // "macro class off on tuesday"
];
/**
 * Cues that usually mean done but also start ordinary event names ("Skip day party", "No Shave November kickoff"):
 * marked done when something matches, otherwise added as an event.
 */
const WEAK_DONE: RegExp[] = [
  /\bskip(?:ping)?\b/i,
  /^no\s+\p{L}/iu,
  /\boff\s+(?:on\s+|this\s+|next\s+)?(?:today|tomorrow|tonight|monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|wed|thu|thur|thurs|fri|sat|sun)\b/i,
];
/** Words that say "mark it done" rather than name the item; stripped from a done title. */
const DONE_WORDS: RegExp[] = [
  /\bas\s+(?=(?:done|complete|completed|finished)\b)/gi, // "mark midterm 2 as done"
  new RegExp(CANCEL.source, 'gi'),
  new RegExp(CANT_MAKE.source, 'gi'),
  /\b(?:lol|lmao|haha|pls|plz|thx|thanks|ty|ok|okay|btw|rn|ugh|tho)\b/gi,
  /\bmark(?:ed|ing)?(?:\s+(?:it|that))?(?:\s+as)?\b/gi,
  /\b(?:don'?t|do not|won'?t|will not|doesn'?t|does not|not)\s+(?:have|having|meet|meeting|happen|happening)\b/gi,
  /\b(?:finished|done(?:\s+with)?|completed|complete|submitted|turned in|handed in|check(?:ed)? off|cross(?:ed)? off|called off|skip(?:ped|ping)?|isn'?t happening|won'?t happen|happening|off)\b/gi,
  /\b(?:no|please|pls|go ahead and|can you|could you|i've|i'm|i|we|we're|you|was|were|is|are|got|been|has|have|had|just|already|my|our|the|did|it|that|all|every|whole|entire)\b/gi,
];
/** Past-tense cues: a bare weekday then means the one just gone ("class was canceled Monday"). */
const PAST = /\b(?:was|were|got|had|did|didn'?t|wasn'?t|weren'?t|yesterday|ago|already|earlier)\b/i;

/** "strong" or "weak" when the sentence marks something done (a class canceled, work finished); null for an add. */
export function doneCue(text: string): 'strong' | 'weak' | null {
  const t = normalizeWords(stripTrigger(text));
  return STRONG_DONE.some((re) => re.test(t)) ? 'strong' : WEAK_DONE.some((re) => re.test(t)) ? 'weak' : null;
}

const OFF_CALENDAR = /\s+(?:from|off(?:\s+of)?|on|in)\s+(?:my|the)\s+(?:calendar|schedule|planner)\b/i;
export const saysDelete = (text: string) => DELETE_WORD.test(normalizeWords(text));
export const isDeleteCommand = (text: string) => DELETE_COMMAND.test(normalizeWords(text.trim()));

/** True when a done sentence's title is only command words ("cancel", "mark as done"): nothing was named. */
export function isEmptyDoneTitle(title: string): boolean {
  let rest = normalizeWords(title).replace(DELETE_COMMAND, ' ');
  for (const re of DONE_WORDS) rest = rest.replace(re, ' ');
  return !/[\p{L}\p{N}]/u.test(rest);
}

/** A name starting with two capitalized words ("No Frills cooking club", "Done Deal party"). */
const CAPITALIZED_NAME = /^\p{Lu}\p{L}*[\s-]+\p{Lu}/u;

/** True when the sentence marks something done rather than adding an item. */
export function isDoneSentence(text: string): boolean {
  return doneCue(text) !== null;
}

const LEAD_IN = /^(i\s+have|i've\s+got|i\s+got|i've|there's|there\s+is)\s+((a|an|my)\s+)?/i;
const FILLER = new Set('um umm uh uhh hmm hm erm er ah oh ok okay like so yeah yes hey hi hello the a an and i you well'.split(' '));
const KEY_ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].flatMap((r) => [r, [...r].reverse().join('')]);
/** Keyboard mashing: 4+ neighbouring keys ("asdf", "hjkl") or 5+ letters with no vowel ("sdfgx"). */
const isMash = (w: string) => (w.length >= 4 && KEY_ROWS.some((r) => r.includes(w))) || (w.length >= 5 && !/[aeiouy]/.test(w));

const WEEKDAY_NAMES = '(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat)';
const WEEK_AND_DAY = new RegExp(`\\b(?:(next|this|last)\\s+week(?:['’]s)?\\s+(?:on\\s+)?${WEEKDAY_NAMES}|${WEEKDAY_NAMES}\\s+(?:of\\s+)?(next|this|last)\\s+week)\\b`, 'gi');

function pinWeekdays(text: string, now: Date, tz: string): string {
  const today = utcToZoned(now, tz).date;
  return text.replace(WEEK_AND_DAY, (_m, week1?: string, day1?: string, day2?: string, week2?: string) => {
    const week = (week1 ?? week2 ?? '').toLowerCase();
    const day = WEEKDAYS.findIndex((w) => w.startsWith((day1 ?? day2 ?? '').toLowerCase().slice(0, 3)));
    const date = addDays(today, (week === 'next' ? 7 : week === 'last' ? -7 : 0) - weekdayOf(today) + day);
    return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });
  });
}

/** chrono reads dates in the machine's zone, so give it a reference whose local fields are the user's wall time. */
function wallClock(now: Date, tz: string): Date {
  const local = utcToZoned(now, tz);
  const [y, mo, d] = local.date.split('-').map(Number);
  const [hh, mm] = local.time.split(':').map(Number);
  return new Date(y, mo - 1, d, hh, mm);
}

const isoOf = (c: chrono.ParsedComponents) => `${c.get('year')}-${pad(c.get('month')!)}-${pad(c.get('day')!)}`;

/** chrono, plus a bare day of the month ("on the 7th", "the 21st"), which it doesn't read on its own. */
const dateParser = chrono.casual.clone();
dateParser.parsers.push({
  pattern: () => /(?:\bon\s+)?(?:\bthe\s+)?\b(\d{1,2})(?:st|nd|rd|th)\b/i,
  extract: (_context, match) => {
    const day = Number(match[1]);
    return day >= 1 && day <= 31 ? { day } : null;
  },
});

/** The months a bare day of the month could be in: this month, last month, next month (real dates only). */
function dayOfMonthReadings(day: number, today: string): string[] {
  const [y, m] = today.split('-').map(Number);
  return [-1, 0, 1]
    .map((offset) => {
      const first = new Date(Date.UTC(y, m - 1 + offset, 1));
      return `${first.getUTCFullYear()}-${pad(first.getUTCMonth() + 1)}-${pad(day)}`;
    })
    .filter((d) => addDays(d, 0) === d)
    .sort((a, b) => Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b)));
}

const DAY_WORD = '(?:to|tomorrow|today|this|next|last|every|on|at|sun|sunday|mon|monday|tue|tues|tuesday|wed|weds|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday)';
const NAME_NIGHT = new RegExp(`(\\b(?!${DAY_WORD}\\b)\\p{L}+[\\s-]+)(nights?)\\b`, 'giu');
const joined = (text: string, ref: Date) => joinDayAndTime(text, (said) => dateParser.parse(hideNames(said), ref, { forwardDate: true }), DURATION);

/** chrono with forwardDate, except "last Monday", which forwardDate wrongly turns into next Monday. */
function parseDate(input: string, ref: Date): chrono.ParsedResult | undefined {
  // "night" after a name ("poetry night thu 8pm", "game night friday") is part of the name, not a time of day;
  // after a day ("friday night", "tomorrow night") it is a time. Same length, so positions still line up.
  const text = hideNames(input.replace(NAME_NIGHT, (_m, before: string, night: string) => `${before}${night[0]}\u0131${night.slice(2)}`));
  const forward = dateParser.parse(text, ref, { forwardDate: true })[0];
  if (forward && /\b(?:last|past|previous)\b/i.test(forward.text)) return dateParser.parse(text, ref)[0] ?? forward;
  return forward;
}

const afternoon = (c: chrono.ParsedComponents) => (!c.isCertain('meridiem') && c.get('hour')! >= 1 && c.get('hour')! <= 6 ? 12 : 0);

const isDayOnly = (c: chrono.ParsedComponents) => c.isCertain('day') && !c.isCertain('month') && !c.isCertain('weekday');

/**
 * Every date a "done" sentence could mean, likeliest first. Something is often canceled or finished after the fact, so:
 * a bare weekday is the upcoming one, then the one just gone (the other way round in the past tense: "was canceled
 * Monday"); a month and day with no year ("december 7th") is the nearest such day, past or future, then the next
 * nearest. Anything else ("tomorrow", "last Monday", "Jan 5 2027") has one reading. Empty when no day is named.
 */
export function dateReadings(input: string, now: Date, tz: string): string[] {
  const today = utcToZoned(now, tz).date;
  const text = pinDayPhrases(pinWeekdays(normalizeWords(stripTrigger(input)), now, tz), today);
  const result = parseDate(joined(text, wallClock(now, tz)), wallClock(now, tz));
  if (!result) return [];
  const s = result.start;
  if (s.isCertain('weekday') && !s.isCertain('day') && !/\b(?:last|past|previous|next|coming)\b/i.test(result.text)) {
    const upcoming = addDays(today, (s.get('weekday')! - weekdayOf(today) + 7) % 7);
    const previous = addDays(upcoming, -7);
    const readings = PAST.test(text) ? [previous, upcoming] : [upcoming, previous];
    // "friday" said on a Friday may mean next week's.
    if (upcoming === today && !/\bthis\b/i.test(result.text)) readings.push(addDays(today, 7));
    return readings;
  }
  // "on the 7th": the nearest 7th, past or future, then the next nearest.
  if (isDayOnly(s)) return dayOfMonthReadings(s.get('day')!, today).slice(0, 2);
  if (s.isCertain('month') && s.isCertain('day') && !s.isCertain('year')) {
    const year = Number(today.slice(0, 4));
    const md = `${pad(s.get('month')!)}-${pad(s.get('day')!)}`;
    return [year - 1, year, year + 1]
      .map((y) => `${y}-${md}`)
      .filter((d) => addDays(d, 0) === d) // drops Feb 29 outside leap years
      .sort((a, b) => Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b)))
      .slice(0, 2);
  }
  return [isoOf(s)];
}

export function datePhrase(input: string, now: Date, tz: string): string | null {
  const { text, originals } = normalizeWithOriginals(input);
  const result = parseDate(text, wallClock(now, tz));
  return result ? result.text.replace(/\p{L}+/gu, (w) => originals.get(w.toLowerCase()) ?? w) : null;
}

export function isPastTense(text: string): boolean {
  return PAST.test(normalizeWords(text));
}

/**
 * Rule-based parser (chrono-node). Used when no Gemini key is set, and in tests.
 * `asAdd` reads the sentence as a new item even if it has a done cue (a weak cue whose item wasn't found).
 */
export function parseRule(input: string, now: Date, tz: string, { asAdd = false } = {}): QuickAddParse {
  const { text: normalized, originals } = normalizeWithOriginals(stripTrigger(input));
  const asSaid = pinDayPhrases(pinWeekdays(normalized, now, tz), utcToZoned(now, tz).date).replace(/[.!]+$/, '');
  const typed = joined(asSaid, wallClock(now, tz));
  const text = isDeleteCommand(typed) ? typed.replace(OFF_CALENDAR, '') : typed;
  // Only obvious noise (filler, keyboard mashing); real gibberish ("asdf blorp") needs Gemini.
  const words = text.toLowerCase().match(/[a-z']+/g) ?? [];
  const noise = words.every((w) => FILLER.has(w) || isMash(w));
  if (noise || (words.length === 1 && words[0].length < 3)) {
    return { intent: 'unclear', title: input.trim() || '?', kind: 'event', date: null, time: null, durationMinutes: null, location: null };
  }
  const addsIt = asAdd || (isDeleteCommand(text) && !isDeleteCommand(input));
  const intent = !addsIt && isDoneSentence(text) ? 'done' : 'add';
  const deletes = intent === 'done' && isDeleteCommand(text);
  // "turned in my statics design problem 4" is not a place.
  const { minutes, rest: said } = parseDuration(intent === 'done' ? text.replace(/\b(?:turned|handed)\s+in\b/gi, ' ') : text);

  const rest = spellOutTwelve(said);
  const result = parseDate(rest, wallClock(now, tz));
  const range = result ? readTimeRange(result, { sentence: rest, afternoonHours: afternoon(result.start), untilNoon: endsAtNoon(said) }) : null;
  const namesDay = !!result && (result.start.isCertain('day') || result.start.isCertain('weekday'));
  const missing = missingDay(rest, {
    today: utcToZoned(now, tz).date,
    past: intent === 'done',
    slashDates: namesDay ? 'nowhere' : detectKind(text) === 'assignment' ? 'after due' : 'everywhere',
    alreadyRead: (from, to) => !!result?.start.isCertain('day') && from >= result.index && to <= result.index + result.text.length,
  });
  let refusal: string | undefined;
  if (missing) refusal = `There’s no ${missing}, so nothing was ${intent === 'done' ? 'changed' : 'added'}.`;
  else if (range?.backwards && intent === 'add') refusal = 'That ends before it starts, so nothing was added.';
  let date: string | null = null;
  let time: string | null = null;
  let remaining = rest;
  if (result) {
    const s = result.start;
    // A bare day of the month means the next one on or after today ("party on the 7th" said on the 17th: Jan 7).
    date = isDayOnly(s) ? (dayOfMonthReadings(s.get('day')!, utcToZoned(now, tz).date).filter((d) => d >= utcToZoned(now, tz).date).sort()[0] ?? isoOf(s)) : isoOf(s);
    // A bare weekday with no time said on that weekday is today ("party saturday" on a Saturday afternoon), not next
    // week: forwardDate skips it once chrono's implied noon has passed.
    if (s.isCertain('weekday') && !s.isCertain('day') && !s.isCertain('hour') && !/\b(?:last|past|previous|next)\b/i.test(result.text)) {
      const today = utcToZoned(now, tz).date;
      date = addDays(today, (s.get('weekday')! - weekdayOf(today) + 7) % 7);
    }
    if (s.isCertain('hour')) time = range?.time ?? `${pad(s.get('hour')! + afternoon(s))}:${pad(s.get('minute') ?? 0)}`;
    if (!range?.time && time && afternoon(s) && intent === 'add') {
      const { date: today, time: clockNow } = utcToZoned(now, tz);
      const onlyTime = !namesDay && !s.isCertain('month') && !s.isCertain('year');
      const skippedToday = onlyTime || (s.isCertain('weekday') && !s.isCertain('day') && date === addDays(today, 7) && !/\bnext\b/i.test(result.text) && !/\bfollowing\b/i.test(rest));
      if (skippedToday) date = time >= clockNow ? today : addDays(today, namesDay ? 7 : 1);
    }
    if (range?.time && intent === 'add') {
      const { date: today, time: clockNow } = utcToZoned(now, tz);
      const isGone = range.time < clockNow;
      if (!namesDay && range.guessedWrong) date = isGone ? addDays(today, 1) : today;
      else if (date === today && isGone && range.time < '06:00' && /\btonight\b/i.test(result.text)) date = addDays(today, 1);
    }
    remaining = rest.slice(0, result.index) + ' ' + rest.slice(result.index + result.text.length);
  }
  // A done sentence may mean a day already gone ("canceled december 7th").
  if (intent === 'done' && date) date = dateReadings(text, now, tz)[0] ?? date;
  const duration = minutes ?? range?.minutes ?? null;

  // The last "in X" / "at X" left after removing the date is the location.
  let location: string | null = null;
  const loc = remaining.match(/\s(?:in|at|@)\s+((?:(?!\s(?:in|at)\s).)+?)\s*$/i);
  if (loc) {
    location = loc[1].replace(/\s+/g, ' ').trim() || null;
    remaining = remaining.slice(0, loc.index);
  }

  if (intent === 'done') {
    if (deletes) remaining = remaining.replace(DELETE_COMMAND, ' ');
    for (const re of DONE_WORDS) remaining = remaining.replace(re, ' ');
    // "cancel/mark as done my …" leaves stray separators; "for", "on", "and" can be left dangling at the start.
    remaining = remaining.replace(/\s*[/,;&+|]+\s*/g, ' ').replace(/^[\s\p{P}]*(?:(?:and|or|then|for|on|of)\s+)*/iu, '');
  }
  let title = remaining.replace(/\s+/g, ' ').trim().replace(LEAD_IN, '').replace(/\s+(on|at|from|for|by|due)\s*$/i, '').trim();
  title = title.replace(/\s+(on|at|from|for|by|due)\s*$/i, '').trim() || (typed !== asSaid && location?.replace(/^(?:the|my)\s+/i, '')) || text;
  // Spelling fixes are for reading the sentence only: the title keeps what was typed ("Completely Kids", "tues").
  title = title.replace(/\p{L}+/gu, (w) => originals.get(w.toLowerCase()) ?? w);
  title = title[0].toUpperCase() + title.slice(1);
  // A weak cue starting a capitalized name with a clock time is a new event ("No Frills cooking club thu 6pm").
  if (intent === 'done' && time && doneCue(text) === 'weak' && CAPITALIZED_NAME.test(stripTrigger(input))) {
    return parseRule(input, now, tz, { asAdd: true });
  }

  return { intent, title, kind: detectKind(text), date, time, durationMinutes: duration, location, ...(deletes ? { deletes } : {}), ...(refusal ? { refusal } : {}) };
}

/**
 * When a done sentence matched nothing, the add it may have been instead (null: "Couldn't find" stands):
 * - a weak cue ("Skip day party saturday", "No Shave November kickoff friday") that reads like an add: a day or time,
 *   or a name of 2+ words ("No …" needs 4 words or a clock time, so "no gym tomorrow" stays a miss);
 * - a done word starting a capitalized name, with a clock time ("Done Deal party friday 9pm", "Cancel Culture book
 *   club monday 7pm"). "cancel my dentist 3pm" stays a miss.
 */
export function doneFallback(text: string, now: Date, tz: string): QuickAddParse | null {
  const cue = doneCue(text);
  if (!cue) return null;
  const asAdd = parseRule(text, now, tz, { asAdd: true });
  if (cue === 'strong') return asAdd.time && CAPITALIZED_NAME.test(stripTrigger(text)) ? asAdd : null;
  const words = asAdd.title.split(' ').length;
  // "No …" also starts plain misses ("no gym tomorrow"): an add needs a clock time or a long name.
  const addable = /^no\s/i.test(asAdd.title) ? words >= 4 || !!asAdd.time : !!(asAdd.date || asAdd.time) || words >= 2;
  return addable ? asAdd : null;
}
