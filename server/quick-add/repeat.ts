import { addDays, dateRange, todayIn, utcToZoned, weekdayOf, zonedToUtc } from '../../shared/time.js';
import { dateReadings, isDoneSentence, normalizeWords } from './parse-rule.js';
import { DAY, MONTH, MONTH_DAY } from './span.js';

export type Lasts = { days: number } | { months: number };
export type Repeat = {
  weekdays: number[];
  start: string | null;
  until: string | null;
  lasts: Lasts | null;
  partOfDay: string | null;
  rest: string;
  restOnDay: string;
  dayWord: string;
};
export type RepeatReading = Repeat | { refusal: string };
type Clock = { now: Date; tz: string; semesterEnd: string | null };
type Cut = { start: number; end: number };

const NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const GROUPS: Record<string, number[]> = { weekday: [1, 2, 3, 4, 5], weeknight: [1, 2, 3, 4, 5], weekend: [0, 6] };
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

const PLURAL = '(?:(?:sun|mon|tues|wednes|thurs|fri|satur)day|weekday|weeknight|weekend)s';
const SINGULAR = '(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)';
const EDGE = '(?![\\p{L}\\d’\'])';
const ITEM = `\\b(?:${PLURAL}|weekday|weeknight|weekend|${SINGULAR})${EDGE}`;
const NEXT = '(?:\\s*(?:,\\s*(?:(?:and|&)\\s+)?|[/&+–-])\\s*|\\s+(?:(?:and|or|through|thru|to)\\s+)?(?:(?:on|every)\\s+)?)';
const NOT_A_BOUND = '(?<!\\b(?:starting|start|starts|beginning|from|until|till|til|through|thru|ending|next|this|last)\\s+(?:on\\s+)?(?:next\\s+|this\\s+)?)';
const LIST = `${ITEM}(?:${NEXT}${ITEM})*`;
const PLURAL_LIST = `(?:${ITEM}${NEXT})*\\b${PLURAL}${EDGE}(?:${NEXT}${ITEM})*`;
const EVERY = '\\b(?:every|each)\\s+(?:single\\s+)?';
const PART = '(?:night|evening|morning|afternoon)';
const ROUTINE = '(?:meetings?|mtg|sync|stand-?up|check-?in|club|practice|rehearsal|lessons?|session|call|class|seminar|meds?|medication|vitamins?|workout|walk|run|yoga|meditation|journal(?:ing)?)';
const ENDS_THE_NAME = `(?=\\s*(?:$|[,.;)]|\\d|(?:on|at|@|from|until|till|til|through|thru|starting|beginning|for|in|with|every|noon|midnight|all|this)(?![\\p{L}-])|${ITEM}))`;
const EVERY_WEEK = `(?:(?:\\b(?:every|each)\\s+(?:single\\s+)?|\\b(?:once|twice|\\d|two|three|four|five)\\s*(?:x|times|days)?\\s+(?:a|per|every)\\s+)week(?![\\p{L}\\d’'])|\\bweekly${ENDS_THE_NAME})(?:\\s+on(?![\\p{L}]))?`;
const NAMED_ROUTINE = (adverb: string) => `(?<!\\bthe\\s+)\\b${adverb}(?=\\s+(?:\\p{Ll}[\\p{Ll}\\d-]*\\s+){0,2}${ROUTINE}(?![\\p{L}\\d]))`;

const TIME_AFTER = /^\s*,?\s*(?:(?:at|@|from)\s*)?(?:\d{1,2}(?::\d\d)?\s*(?:[ap]\.?m?\b|(?:-|–|to\b)\s*\d)|\d{1,2}:\d\d|\d{1,2}\s*(?=$|(?:until|till|til|from|starting|through|for)\b)|(?:noon|midnight)\b)|^\s*(?:at|@)\s*\d{1,2}(?!\w)/i;
const TIME_BEFORE = /(?:\d\s*(?:[ap]\.?m?\.?)?|\bnoon|\bmidnight)\s*,?\s*$/i;
const CODE_ENDS = /^\s*(?:$|[,.;]|(?:at|@|in|until|till|til|from|starting|beginning|through|thru|all|for)(?!\p{L}))/iu;
const CODE = /(?<![\p{L}\d/’'-])(?:[A-Za-z]{2,7}|[A-Za-z]{1,2}(?:[/–-][A-Za-z]{1,2}){1,6})(?![\p{L}\d/’'-])/gu;
const LETTERS = /^(M)?(TU?)?(W)?(TH|R)?(F)?(SA)?(SU)?$/;
const CODE_DAYS = [1, 2, 3, 4, 5, 6, 0];
const CLEAR_CODES = new Set(['mwf', 'tth', 'tuth', 'mtwthf', 'mtwrf', 'mtuwthf', 'mtwth', 'mtwr']);
const SMALL_CODES = new Set([...CLEAR_CODES, 'mw', 'wf', 'tr', 'mf', 'mth']);

const COUNTS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, couple: 2 };
const COUNT = `(?:\\d{1,3}|${Object.keys(COUNTS).join('|')})`;
const TERM = '(?:semester|sem|term|quarter)';
const ON_DAY = `(?:${DAY})(?!\\s*(?:[ap]\\.?m|:\\d))`;
const IN_MONTH = `(?:${MONTH})(?![\\p{L}\\d])`;
const UNTIL = "(?:(?:\\b(?:from\\s+)?now\\s+)?['’]?\\b(?:until|till|til|through|thru|up\\s+to|ending(?:\\s+(?:on|in))?|ends(?:\\s+(?:on|in))?))\\s+";
const DASH_TO_DATE = `(?<=[ap]m?\\s*)[-–]\\s*(?=${MONTH_DAY})`;
const START = '\\b(?:starting|start|starts|beginning|begins|from|as\\s+of)\\s+(?:on\\s+|in\\s+)?';
const UNKNOWN_END = '(?:the\\s+)?(?:(?:spring|fall|winter|summer|thanksgiving|christmas|reading|midterms?)(?:\\s+(?:break|week))?|break|graduation|commencement|easter|halloween|new\\s+year[’\']?s?|next\\s+(?:semester|term|year))(?![\\p{L}])';

const ONLY_WEEKLY = 'Penciled can only repeat things every week, so nothing was added.';
const NO_DAYS = 'Say which days it repeats on, so nothing was added.';
const TWO_REPEATS = 'That repeats at two different times, so nothing was added. Send them one at a time.';
const SKIPS_A_DATE = 'Penciled can’t leave out a date yet, so nothing was added. Add it, then cancel that day.';
const NO_END = 'Couldn’t tell those dates, so nothing was added. Say one like “until May 1”.';

const UNIT = '(?:days?|weeks?|wks?|months?|years?|quarters?|semesters?|hours?|hrs?|minutes?|mins?|nights?|mornings?|evenings?|weekends?)';
const ORDINAL = '(?:first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th)';
const ADVERB = '(?:bi-?weekly|semi-?weekly|fortnightly|bi-?monthly|monthly|yearly|annually|quarterly)';
const TOO_RARE = [
  `\\bevery\\s*other\\s+(?:${UNIT}|${SINGULAR})s?${EDGE}`,
  `\\bevery\\s+(?:second|third|fourth|2nd|3rd|4th|few|couple(?:\\s+of)?|\\d+|two|three|four|five|six|seven|eight|nine|ten|twelve)\\s+(?:${UNIT}|${SINGULAR})s?${EDGE}`,
  `\\b(?:every|each)\\s+(?:${ORDINAL}|\\d{1,2}(?:st|nd|rd|th)|month|year|quarter|hour|half\\s+hour|${IN_MONTH})${EDGE}`,
  `\\b(?:once|twice|\\d+\\s*(?:x|times)|(?:one|two|three|four)\\s+times)\\s+(?:a|per|every|each)\\s+(?:month|year|quarter)${EDGE}`,
  `\\b${ORDINAL}\\s+${SINGULAR}s?\\s+of\\s+(?:every|each)\\s+month`,
  `\\balternat(?:e|ing)\\s+(?:weeks?|${SINGULAR}s?)${EDGE}`,
  `\\b${ADVERB}${ENDS_THE_NAME}`,
].map((source) => new RegExp(source, 'iu'));
const RARE_AT_START = /^\W*(?:[Bb]i-?weekly|[Ff]ortnightly)\s+(?!\p{Lu})/u;

export function refuseRepeat(said: string): string | null {
  const text = spelled(said).text;
  return RARE_AT_START.test(text) || TOO_RARE.some((re) => re.test(text)) ? ONLY_WEEKLY : null;
}

function spell(word: string): string {
  const day = word.length > 6 && /s$/i.test(word) ? normalizeWords(word.slice(0, -1)).toLowerCase() : '';
  return NAMES.includes(day) ? `${day}s` : normalizeWords(word);
}

function spelled(typed: string): { text: string; typedAt: number[] } {
  let text = '';
  const typedAt: number[] = [];
  for (const { 0: piece, index } of typed.matchAll(/\d*\p{L}+|[^\p{L}]/gu)) {
    const word = spell(piece);
    for (let i = 0; i < word.length; i++) typedAt.push(index + Math.min(i, piece.length));
    text += word;
  }
  return { text, typedAt: [...typedAt, typed.length] };
}

const find = (text: string, source: string) => new RegExp(source, 'iu').exec(text);
const cutOf = (m: RegExpExecArray): Cut => ({ start: m.index, end: m.index + m[0].length });
const blank = (text: string, cuts: Cut[]) => cuts.reduce((t, { start, end }) => t.slice(0, start) + ' '.repeat(end - start) + t.slice(end), text);
const sorted = (days: number[]) => [...new Set(days)].sort((a, b) => a - b);

function between(first: number, last: number): number[] {
  const days = [first];
  while (days[days.length - 1] !== last) days.push((days[days.length - 1] + 1) % 7);
  return days;
}

function daysIn(list: string): number[] {
  const items = [...list.matchAll(new RegExp(ITEM, 'giu'))];
  const days = items.map(({ 0: word }) => {
    const name = word.toLowerCase();
    return GROUPS[name.replace(/s$/, '')] ?? [NAMES.findIndex((day) => day.startsWith(name.slice(0, 3)))];
  });
  const joins = items.slice(1).map((item, i) => list.slice(items[i].index + items[i][0].length, item.index).trim().toLowerCase());
  const isDashedList = joins.length > 1 && joins.every((join) => /^[-–]$/.test(join));
  const ranges = joins.flatMap((join, i) => (/^(?:through|thru|to)\b/.test(join) || (!isDashedList && /^[-–]$/.test(join)) ? between(days[i][0], days[i + 1][0]) : []));
  return sorted([...days.flat(), ...ranges]);
}

function codeDays(code: string): { weekdays: number[]; clear: boolean } | null {
  const parts = code.split(/[/–-]/);
  const letters = parts.join('');
  const small = letters.toLowerCase();
  const isDashed = /[–-]/.test(code);
  const looksRight = letters === letters.toUpperCase() || /^(?:M|Tu?|W|Th|R|F|Sa|Su)+$/.test(letters) || CLEAR_CODES.has(small) || (letters === small && (parts.length > 1 || SMALL_CODES.has(small)));
  const days = parts.map((part) => LETTERS.exec(part.toUpperCase())?.slice(1).flatMap((letter, i) => (letter ? [CODE_DAYS[i]] : [])) ?? []);
  const all = days.flat();
  if (!looksRight || days.some((d) => !d.length) || all.length < 2 || new Set(all).size < all.length) return null;
  if (isDashed && parts.length > 2) return { weekdays: sorted(all), clear: true };
  return isDashed ? { weekdays: sorted(between(days[0][0], days[1][0])), clear: true } : { weekdays: sorted(all), clear: CLEAR_CODES.has(small) };
}

type Found = { cut: Cut; weekdays: number[]; more?: Cut[]; guarded?: boolean; partOfDay?: string };

function findCode(text: string): Found | null {
  for (const { 0: code, index } of text.matchAll(CODE)) {
    const read = codeDays(code);
    if (!read) continue;
    const before = text.slice(0, index);
    const after = text.slice(index + code.length);
    const lead = /\b(?:every|each|weekly|on)\s+(?:on\s+)?$/i.exec(before);
    if (!lead && !TIME_AFTER.test(after) && !TIME_BEFORE.test(before) && !(read.clear && CODE_ENDS.test(after))) continue;
    return { cut: { start: lead ? lead.index : index, end: index + code.length }, weekdays: read.weekdays, guarded: true };
  }
  return null;
}

function findList(text: string): { cut: Cut; weekdays: number[] } | null {
  const m = find(text, `(?:\\bon\\s+)?${NOT_A_BOUND}${LIST}`);
  return m && { cut: cutOf(m), weekdays: daysIn(m[0]) };
}

function findWeekdays(text: string): Found | { refusal: string } | null {
  const every = find(text, `${EVERY}(?:week\\s+(?:on\\s+)?)?(${LIST})|\\bweekly\\s*,?\\s*(?:on\\s+|every\\s+)?(${LIST})`);
  if (every) return { cut: cutOf(every), weekdays: daysIn(every[1] ?? every[2]) };

  const week = find(text, EVERY_WEEK);
  if (week) {
    const without = blank(text, [cutOf(week)]);
    const named = findList(without) ?? findCode(without);
    if (named) return { cut: cutOf(week), more: [named.cut], weekdays: named.weekdays };
    if (/\b(?:twice|\d|two|three|four|five)\b/i.test(week[0])) return { refusal: NO_DAYS };
    return { cut: cutOf(week), weekdays: [] };
  }

  const everyDay = find(text, `${EVERY}(?:day|(${PART}))${EDGE}(?!\\s+(?:is|of)\\b)`) ?? find(text, `\\bdaily${ENDS_THE_NAME}`)
    ?? new RegExp('\\b[Ee]veryday(?!\\s+\\p{Lu})', 'u').exec(text);
  if (everyDay) return { cut: cutOf(everyDay), weekdays: EVERY_DAY, guarded: true, partOfDay: everyDay[1] };
  if (new RegExp(NAMED_ROUTINE('[Dd]aily'), 'u').test(text)) return { cut: { start: 0, end: 0 }, weekdays: EVERY_DAY, guarded: true };

  const parts = find(text, `(?:\\bon\\s+)?${NOT_A_BOUND}(${LIST})(?=\\s+${PART}s${EDGE})`);
  if (parts) return { cut: cutOf(parts), weekdays: daysIn(parts[1]), guarded: true };

  const plural = find(text, `(?<!\\b(?:at|from|tgi|tgif|ruby|@)\\s+)(?:\\b(?:on|all)\\s+)?(?<!\\b(?:at|from|tgi|tgif|ruby|@)\\s+)${PLURAL_LIST}`);
  if (plural) return { cut: cutOf(plural), weekdays: daysIn(plural[0]), guarded: true };

  if (new RegExp(NAMED_ROUTINE('[Ww]eekly'), 'u').test(text)) {
    const named = findList(text) ?? findCode(text);
    if (named) return named;
  }
  const slashed = find(text, `${ITEM}(?:/${ITEM})+`);
  if (slashed && (TIME_AFTER.test(text.slice(cutOf(slashed).end)) || TIME_BEFORE.test(text.slice(0, slashed.index))) && !/^sat\w*\/sun/i.test(slashed[0])) {
    return { cut: cutOf(slashed), weekdays: daysIn(slashed[0]), guarded: true };
  }
  return findCode(text);
}

const RECENT = 30;

function readDay(said: string, from: string, tz: string): string | null {
  const readings = dateReadings(said, zonedToUtc(from, '12:00', tz), tz);
  const nearest = readings.find((date) => date >= addDays(from, find(said, MONTH_DAY) ? -RECENT : 0));
  return nearest ?? readings[0] ?? null;
}

const lastOfMonth = (date: string) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).toISOString().slice(0, 10);
const addMonths = (date: string, months: number) => {
  const first = new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1 + months, 1)).toISOString().slice(0, 10);
  const last = lastOfMonth(first);
  const same = `${first.slice(0, 8)}${date.slice(8)}`;
  return same < last ? same : last;
};
export const lastDay = (first: string, lasts: Lasts) => addDays('days' in lasts ? addDays(first, lasts.days) : addMonths(first, lasts.months), -1);

function firstOfMonth(said: string, from: string): string {
  const month = new Date(`${said.replace(/[^a-z]/gi, '').slice(0, 3)} 1 2000`).getMonth() + 1;
  const year = Number(from.slice(0, 4)) + (month < Number(from.slice(5, 7)) ? 1 : 0);
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

const saturdayOf = (date: string) => addDays(date, 6 - weekdayOf(date));
const nextSunday = (date: string) => addDays(saturdayOf(date), 1);

type Bounds = { start: string | null; until: string | null; lasts: Lasts | null; cuts: Cut[]; refusal?: string };

function readStart(text: string, today: string, tz: string): { date: string; cut: Cut } | 'unknown' | null {
  const m = find(text, `(?:${START}|\\bbetween\\s+)(?:(next\\s+(?:week|month))${EDGE}|(${ON_DAY})|(${IN_MONTH})|now${EDGE})`)
    ?? find(text, `(?<![\\p{L}\\d/])()(${MONTH_DAY})()(?=\\s*(?:-|–|to|until|till|through|thru)\\s*(?:${ON_DAY}|${IN_MONTH}))`);
  if (!m) return null;
  const [, next, day, month] = m;
  if (next) return { date: /week/i.test(next) ? nextSunday(today) : addDays(lastOfMonth(today), 1), cut: cutOf(m) };
  if (month) return { date: firstOfMonth(month, today), cut: cutOf(m) };
  if (!day) return { date: today, cut: cutOf(m) };
  const date = readDay(day, today, tz);
  return date ? { date, cut: cutOf(m) } : 'unknown';
}

function readBounds(text: string, today: string, { tz, semesterEnd }: Clock): Bounds {
  const bounds: Bounds = { start: null, until: null, lasts: null, cuts: [] };
  const start = readStart(text, today, tz);
  if (start === 'unknown') return { ...bounds, refusal: NO_END };
  if (start) Object.assign(bounds, { start: start.date < today ? today : start.date, cuts: [start.cut] });
  const from = start?.date ?? today;
  const cutTo = (m: RegExpExecArray, until: string | null, more: Partial<Bounds> = {}): Bounds => ({ ...bounds, until, ...more, cuts: [...bounds.cuts, cutOf(m)] });

  const after = start ? `(?:${UNTIL}|(?<=^\\s{${start.cut.end}})\\s*(?:[-–]\\s*|to\\s+|and\\s+))` : `(?:${UNTIL}|${DASH_TO_DATE})`;
  const left = start ? ' '.repeat(start.cut.end) + text.slice(start.cut.end) : text;
  const readUntil = (rest: string) => find(left, `${after}${rest}`) ?? (start ? find(text, `${UNTIL}${rest}`) : null);

  const term = readUntil(`(?:the\\s+)?(?:end\\s+of\\s+(?:the\\s+|this\\s+)?(?:${TERM}|school|classes)|(?:this\\s+)?(?:${TERM}|classes|school)(?:['’]?s)?\\s+(?:ends?|is\\s+over|over|is\\s+done|finish(?:es)?)|finals(?:\\s+week)?)${EDGE}`)
    ?? find(text, `(?:\\b(?:for|throughout|during)\\s+)?\\b(?:all|this|(?:the\\s+)?(?:whole|entire|rest\\s+of\\s+(?:the|this))|(?<=\\b(?:throughout|during)\\s+)the)\\s+${TERM}(?:\\s+long)?${EDGE}`);
  if (term) return cutTo(term, semesterEnd);

  const edge = readUntil(`(?:the\\s+)?end\\s+of\\s+(?:(?:the|this)\\s+)?(?:(week|month|year)|(${IN_MONTH}))`)
    ?? find(text, `(?:\\bfor\\s+)?\\b(?:all|this|(?:the\\s+)?(?:whole|entire|rest\\s+of\\s+(?:the|this)))\\s+(week|month|year)${EDGE}()`);
  if (edge) {
    const [, unit, month] = edge;
    if (month) return cutTo(edge, lastOfMonth(firstOfMonth(month, from)));
    return cutTo(edge, /week/i.test(unit) ? saturdayOf(from) : /month/i.test(unit) ? lastOfMonth(from) : `${from.slice(0, 4)}-12-31`);
  }

  const next = readUntil(`next\\s+(week|month)${EDGE}`);
  if (next) return cutTo(next, /week/i.test(next[1]) ? saturdayOf(from) : lastOfMonth(from));
  const day = readUntil(`(${ON_DAY})`);
  if (day) {
    const until = readDay(day[1], from, tz);
    return until ? cutTo(day, until) : { ...bounds, refusal: NO_END };
  }
  const month = readUntil(`(${IN_MONTH})`);
  if (month) {
    const first = firstOfMonth(month[1], from);
    const isWhole = /through|thru|\bto\b|[-–]|\band\b|end/i.test(month[0].slice(0, -month[1].length)) || first.slice(0, 7) === from.slice(0, 7);
    return cutTo(month, isWhole ? lastOfMonth(first) : addDays(first, -1));
  }
  if (readUntil(UNKNOWN_END) || find(text, `${START}(?:${UNKNOWN_END})`)) return { ...bounds, refusal: NO_END };

  const length = find(text, `\\bfor\\s+(?:the\\s+)?(?:next\\s+)?(${COUNT})?\\s*(?:of\\s+)?(day|week|wk|month|year)s?${EDGE}`);
  if (length) {
    const count = length[1] ? COUNTS[length[1].toLowerCase()] ?? Number(length[1]) : 1;
    const unit = length[2].toLowerCase();
    const lasts = unit === 'day' ? { days: count } : unit === 'month' ? { months: count } : unit === 'year' ? { months: 12 * count } : { days: 7 * count };
    return count > 0 ? cutTo(length, null, { lasts }) : bounds;
  }
  if (start) return bounds;

  const inside = find(text, `(?:\\b(?:in|of|during)\\s+(${IN_MONTH})|\\bnext\\s+(week|month)${EDGE})`);
  if (!inside) return bounds;
  const [, name, unit] = inside;
  const first = name ? firstOfMonth(name, today) : /week/i.test(unit) ? nextSunday(today) : addDays(lastOfMonth(today), 1);
  return cutTo(inside, /week/i.test(unit ?? '') ? saturdayOf(first) : lastOfMonth(first), { start: first < today ? today : first });
}

const ONE_DAY = new RegExp(`\\b(?:${SINGULAR}(?!\\s+(?:prep|tutoring|practice)\\b)${EDGE}|today|tonight|tomorrow)\\b|${MONTH_DAY}`, 'iu');
const A_TIME = '\\d{1,2}(?::\\d\\d)?\\s*(?:[ap]\\.?m?)?';
const TWO_TIMES = `(?<![\\p{L}\\d:])${A_TIME}\\s*(?:,|and|&)+\\s*(?:at\\s+)?\\d{1,2}(?::\\d\\d)?\\s*(?:[ap]\\.?m?)(?![\\p{L}])`;
const SECOND_TIME = new RegExp(`${TWO_TIMES}|(?:,|\\band\\b|&)\\s*(?:on\\s+)?${ITEM}\\s+(?:at\\s+)?\\d`, 'iu');
const tidy = (text: string) => text.replace(/\s+/g, ' ').replace(/\s+,/g, ',').replace(/^[\s,;–-]+|[\s,;–-]+$/g, '').replace(/(?:\s+(?:and|on))+$/i, '');

const CLOCK_WORDS = /\b(?:\d[\d:]*\s*(?:[ap]\.?m?)?|noon|midnight|night|morning|evening|afternoon|at|from|to)\b/gi;
export const namesNothing = (rest: string) => !/\p{L}/u.test(rest.replace(CLOCK_WORDS, ''));

export function readRepeat(said: string, clock: Clock): RepeatReading | null {
  const { text, typedAt } = spelled(said);
  const refusal = refuseRepeat(said);
  if (refusal) return { refusal };
  const found = findWeekdays(text);
  if (!found || 'refusal' in found) return found;

  const days = [found.cut, ...(found.more ?? [])];
  const [main] = found.more ?? days;
  const daypart = new RegExp(`^\\s+(${PART})s?${EDGE}`, 'iu').exec(text.slice(main.end));
  if (daypart) main.end += daypart[0].length;
  const partOfDay = (found.partOfDay ?? daypart?.[1])?.toLowerCase() ?? null;
  const except = find(blank(text, days), `(?:,\\s*)?\\b(?:except|but\\s+not|but|besides)\\s+(?:for\\s+|on\\s+)?(${LIST})`);
  if (except) days.push(cutOf(except));
  const skipped = except ? daysIn(except[1]) : [];
  const bounds = readBounds(blank(text, days), todayIn(clock.tz, clock.now), clock);
  const outside = blank(text, [...days, ...bounds.cuts]);
  if (found.guarded && ONE_DAY.test(outside)) return null;
  if (find(outside, `\\b(?:except|but\\s+not|besides)\\s+(?:for\\s+|on\\s+)?${MONTH_DAY}`)) return { refusal: SKIPS_A_DATE };
  if (bounds.refusal) return { refusal: bounds.refusal };
  if (found.weekdays.length && SECOND_TIME.test(outside)) return { refusal: TWO_REPEATS };

  const dayWord = NAMES[found.weekdays[0] ?? 0];
  const cuts = [...days, ...bounds.cuts].sort((a, b) => a.start - b.start);
  const keep = found.weekdays.length ? hideDays : (kept: string) => kept;
  const without = (inPlace: string) => {
    let out = '';
    let at = 0;
    for (const cut of cuts) {
      out += `${keep(said.slice(at, Math.max(at, typedAt[cut.start])))} ${cut === main ? inPlace : ''} `;
      at = Math.max(at, typedAt[cut.end]);
    }
    return tidy(out + keep(said.slice(at)));
  };
  const bareHour = /^\s*,?\s*\d{1,2}(?::\d\d)?\s*$/.test(outside.slice(main.end)) ? ' at' : '';
  const onDay = `${dayWord}${partOfDay ? ` ${partOfDay}` : ''}${bareHour}`;
  const rest = without('');
  if (found.guarded && namesNothing(rest)) return null;
  return {
    weekdays: found.weekdays.filter((day) => !skipped.includes(day)),
    start: bounds.start,
    until: bounds.until,
    lasts: bounds.lasts,
    partOfDay,
    rest,
    restOnDay: without(found.weekdays.length ? onDay : bareHour),
    dayWord,
  };
}

export function firstDay(weekdays: number[], from: string, time: string | null, { now, tz }: Pick<Clock, 'now' | 'tz'>): string {
  const today = utcToZoned(now, tz);
  const isGone = from <= today.date && time !== null && time < today.time;
  const start = isGone ? addDays(today.date, 1) : from < today.date ? today.date : from;
  return dateRange(start, addDays(start, 6)).find((date) => !weekdays.length || weekdays.includes(weekdayOf(date))) ?? start;
}

const HIDDEN = '\u2060';
const hideDays = (text: string) => text.replace(new RegExp(`\\b${SINGULAR}s?${EDGE}`, 'giu'), (day) => day[0] + HIDDEN + day.slice(1));
export const showDays = (text: string) => text.replaceAll(HIDDEN, '');

const HELD = 0xe000;

const NEXT_NAME = /^\s+(?!(?:at|from|in|with|for|until|till|til|through|thru|starting|beginning|noon|night|morning|evening|afternoon|and|every|weekly)\b)\p{L}/iu;
const startsNextRequest = (list: string, before: string, after: string) =>
  new RegExp(`^[^,]*,\\s*${ITEM}$`, 'iu').test(list) && NEXT_NAME.test(after) && /\p{L}/u.test(before);

export function holdDayLists(text: string): { held: string; restore: (piece: string) => string } {
  const none = { held: text, restore: (piece: string) => piece };
  const { text: spelledOut, typedAt } = spelled(text);
  if (isDoneSentence(text) || !findWeekdays(spelledOut)) return none;
  const everyList = `(?:${EVERY}(?:week\\s+(?:on\\s+)?)?|\\bweekly\\s*(?:on\\s+)?)${LIST}`;
  const lists = find(spelledOut, EVERY_WEEK) ? LIST : `${everyList}|${PLURAL_LIST}`;
  const separators: string[] = [];
  let held = '';
  let at = 0;
  for (const m of spelledOut.matchAll(new RegExp(`${lists}|${TWO_TIMES}`, 'giu'))) {
    if (startsNextRequest(m[0], spelledOut.slice(0, m.index), spelledOut.slice(m.index + m[0].length))) continue;
    for (const join of m[0].matchAll(/(?:\s|,|&|\band\b)+/gi)) {
      const [from, to] = [typedAt[m.index + join.index], typedAt[m.index + join.index + join[0].length]];
      held += text.slice(at, from) + String.fromCharCode(HELD + separators.length);
      separators.push(text.slice(from, to));
      at = to;
    }
  }
  if (!separators.length) return none;
  return {
    held: held + text.slice(at),
    restore: (piece) => piece.replace(/[\ue000-\uf8ff]/g, (mark) => separators[mark.charCodeAt(0) - HELD] ?? mark),
  };
}
