import { addDays, dateRange, todayIn, utcToZoned, weekdayOf } from '../../shared/time.js';
import { isDoneSentence, normalizeWords } from './parse-rule.js';
import { cutOf, EDGE, find, IN_MONTH, readBounds, UNKNOWN_END, type Clock, type Cut, type Lasts } from './repeat-dates.js';
import { MONTH, MONTH_DAY } from './span.js';

export type Repeat = {
  weekdays: number[];
  start: string | null;
  until: string | null;
  lasts: Lasts | null;
  partOfDay: string | null;
  rest: string;
  restOnDay: string;
  dayWord: string;
  show: (text: string) => string;
};
export type RepeatReading = Repeat | { refusal: string };

const NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const GROUPS: Record<string, number[]> = { weekday: [1, 2, 3, 4, 5], weeknight: [1, 2, 3, 4, 5], weekend: [0, 6] };
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const CODES: Record<string, number[]> = {
  mwf: [1, 3, 5], 'm/w/f': [1, 3, 5], 'm-w-f': [1, 3, 5], 'mon/wed/fri': [1, 3, 5], tth: [2, 4], tuth: [2, 4], 't/th': [2, 4], 'tu/th': [2, 4],
  mtwthf: [1, 2, 3, 4, 5], mtwrf: [1, 2, 3, 4, 5], 'm-f': [1, 2, 3, 4, 5], mw: [1, 3], 'm/w': [1, 3], tr: [2, 4], 'm/th': [1, 4],
};
const LED_CODES: Record<string, number[]> = { ...CODES, mth: [1, 4], wf: [3, 5], 'w/f': [3, 5], mf: [1, 5], 'm/f': [1, 5], tf: [2, 5], 't/f': [2, 5] };
const NEEDS_A_TIME = new Set(['mw', 'm/w', 'tr', 'm/th']);

const SINGULAR = '(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)';
const ITEM = `\\b(?:(?:(?:sun|mon|tues|wednes|thurs|fri|satur)day|weekday|weeknight|weekend)s?|${SINGULAR})${EDGE}`;
const LIST = `${ITEM}(?:(?:\\s*(?:,\\s*(?:(?:and|&)\\s+)?|[/&+–-])\\s*|\\s+(?:(?:and|or)\\s+(?:(?:on|every)\\s+)?|(?:through|thru|to)\\s+)?)${ITEM})*`;
const EVERY = '\\b(?:every|each)\\s+(?:single\\s+)?';
const PART = '(?:night|evening|morning|afternoon)';
const AFTER_WORDS = '(?:on|at|from|until|till|til|through|thru|starting|beginning|ending|ends|for|in|with|except|but|every|each|weekly|daily|noon|midnight|all|this|next)(?![\\p{L}-])';
const ENDS_THE_NAME = `(?=\\s*(?:$|[^\\p{L}\\s]|${AFTER_WORDS}|${ITEM}))`;
const EVERY_WEEK = `(?:${EVERY}week${EDGE}|(?:\\b(?:once|twice|\\d|two|three|four|five)\\s*(?:x|times|days)?\\s+(?:(?:a|per|every)\\s+week|weekly)|\\bweekly)${ENDS_THE_NAME})(?:\\s+on(?![\\p{L}]))?`;
const LEAD = /\b(?:every|each)\s+(?:single\s+)?(?:week\s+(?:on\s+)?)?$|\bweekly\s*,?\s*(?:on\s+|every\s+)?$/iu;
const BOUND = /\b(?:starting|starts?|beginning|from|until|till|til|through|thru|ending|ends|next|this|last)\s+(?:on\s+)?(?:next\s+|this\s+)?$/iu;
const OF_A_NAME = /(?:^|\W)(?:at|from|the|tgif?|ruby|first|second|third|fourth|last|\d+|two|three|four|five|six|@)\s*$/iu;
const CAPITALIZED = /\S\s+\p{Lu}\p{L}*\s+$/u;
const OF_A_PERSON_OR_PLACE = /(?:^|\W)(?:at|vs|with|my|the|for|of|call|email|next|this)\s+$|w\/\s*$/iu;
const TIME_AFTER = /^\s*,?\s*(?:(?:at|@|from)\s*)?(?:\d{1,2}(?::\d\d)?\s*(?:[ap]\.?m?\b|(?:-|–|to\b)\s*\d)|\d{1,2}:\d\d|\d{1,2}\s*(?=$|(?:until|till|til|from|starting|through|for)\b)|(?:noon|midnight)\b)|^\s*(?:at|@)\s*\d{1,2}(?!\w)/iu;
const TIME_BEFORE = /(?:\d\s*(?:[ap]\.?m?\.?)?|\bnoon|\bmidnight)\s*,?\s*$/iu;
const AFTER_CODE = new RegExp(`^\\s*(?:$|[,.;]|${AFTER_WORDS})`, 'iu');

const ONLY_WEEKLY = 'Penciled can only repeat things every week, so nothing was added.';
const NO_NAME = 'Say what repeats, so nothing was added.';
const NO_DAYS = 'Say which days it repeats on, so nothing was added.';
const TWO_REPEATS = 'That repeats at two different times, so nothing was added. Send them one at a time.';
const SKIPS_A_DATE = 'Penciled can’t leave out a date yet, so nothing was added. Add it, then cancel that day.';

const UNIT = '(?:days?|weeks?|wks?|months?|years?|quarters?|semesters?|hours?|hrs?|minutes?|mins?|nights?|mornings?|evenings?|weekends?)';
const ORDINAL = '(?:first|second|third|fourth|fifth|last|1st|2nd|3rd|4th|5th)';
const ADVERB = '(?:bi-?weekly|semi-?weekly|fortnightly|bi-?monthly|monthly|yearly|annually|quarterly)';
const TOO_RARE = [
  `\\bevery\\s*other\\s+(?:${UNIT}|${SINGULAR})s?${EDGE}`,
  `\\bevery\\s+(?:second|third|fourth|2nd|3rd|4th|few|couple(?:\\s+of)?|\\d+|two|three|four|five|six|seven|eight|nine|ten|twelve)\\s+(?:${UNIT}|${SINGULAR})s?${EDGE}`,
  `\\b(?:every|each)\\s+(?:(?:\\d{1,2}(?:st|nd|rd|th)|month|year|quarter|hour|half\\s+hour|${IN_MONTH})${ENDS_THE_NAME}|${ORDINAL}\\s+${SINGULAR}s?${EDGE})`,
  `\\b(?:once|twice|\\d+\\s*(?:x|times)|(?:one|two|three|four)\\s+times)\\s+(?:a|per|every|each)\\s+(?:month|year|quarter)${ENDS_THE_NAME}`,
  `\\b${ORDINAL}\\s+${SINGULAR}s?\\s+of\\s+(?:every|each)\\s+month`,
  `\\balternat(?:e|ing)\\s+(?:weeks?|${SINGULAR}s?)${EDGE}`,
  `\\b${ADVERB}${ENDS_THE_NAME}`,
].map((source) => new RegExp(source, 'iu'));

export const refuseRepeat = (said: string): string | null => (TOO_RARE.some((re) => re.test(spelled(said).text)) ? ONLY_WEEKLY : null);

function spell(word: string): string {
  const day = word.length > 6 && /s$/i.test(word) ? normalizeWords(word.slice(0, -1)).toLowerCase() : '';
  return NAMES.includes(day) ? `${/^\p{Lu}/u.test(word) ? day[0].toUpperCase() + day.slice(1) : day}s` : normalizeWords(word);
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
  const joins = items.slice(1).map((item, i) => list.slice(items[i].index + items[i][0].length, item.index).trim());
  const isDashedList = joins.length > 1 && joins.every((join) => /^[-–]$/.test(join));
  const ranges = isDashedList ? [] : joins.flatMap((join, i) => (/^(?:through|thru|to|[-–])/i.test(join) ? between(days[i][0], days[i + 1][0]) : []));
  return sorted([...days.flat(), ...ranges]);
}

type DayList = Cut & { text: string; before: string; after: string };
type Found = { cut: Cut; weekdays: number[]; more?: Cut[]; guarded?: boolean; isClear?: boolean; partOfDay?: string };

const matches = (text: string, source: string): DayList[] => [...text.matchAll(new RegExp(source, 'giu'))].map(({ 0: found, index }) => {
  const end = index + found.length;
  return { start: index, end, text: found, before: text.slice(Math.max(0, index - 60), index), after: text.slice(end, end + 60) };
});
const withLead = (list: DayList, lead: RegExp): Cut => ({ start: list.start - (lead.exec(list.before)?.[0].length ?? 0), end: list.end });
const isPlural = ({ text, after }: DayList) => new RegExp(`(?:day|night|end)s${EDGE}`, 'iu').test(text) || new RegExp(`^\\s+${PART}s${EDGE}`, 'iu').test(after);
const isOfAName = ({ text, before, after }: DayList) => OF_A_NAME.test(before) || (!before && /^\s+(?:for|with|in)\b/i.test(after)) || new RegExp(`^${SINGULAR}\\s+\\p{L}+days$`, 'iu').test(text) || (/^\p{Lu}/u.test(text) && CAPITALIZED.test(before));
const codeOf = ({ text }: DayList, codes: Record<string, number[]>) => codes[text.toLowerCase().replaceAll('–', '-')];

function findCode(codes: DayList[], isRepeat = false): Found | null {
  for (const code of codes) {
    const lead = /\b(?:every|each|weekly|on)\s+(?:on\s+)?$/iu;
    const weekdays = codeOf(code, isRepeat || lead.test(code.before) ? LED_CODES : CODES);
    if (!weekdays || OF_A_PERSON_OR_PLACE.test(code.before)) continue;
    const isClear = code.text.toLowerCase() in CODES && !NEEDS_A_TIME.has(code.text.toLowerCase());
    const isAtTheEnd = AFTER_CODE.test(code.after);
    const hasTime = TIME_AFTER.test(code.after) || (isAtTheEnd && TIME_BEFORE.test(code.before));
    if (hasTime || LEAD.test(code.before) || (isAtTheEnd && isClear)) return { cut: withLead(code, lead), weekdays, guarded: true, isClear };
  }
  return null;
}

function findWeekdays(text: string): Found | { refusal: string } | null {
  const lists = matches(text, LIST);
  const codes = matches(text, `(?<![\\p{L}\\d/’'-])[a-z]+(?:[/–-][a-z]+){0,2}(?![\\p{L}\\d/’'-])`);
  const every = lists.find((list) => LEAD.test(list.before));
  if (every) return { cut: withLead(every, LEAD), weekdays: daysIn(every.text) };

  const onDays = /\b(?:on|all)\s+$/iu;
  const isRange = (list: DayList) => /\bfrom\s+$/iu.test(list.before) && /[-–]|\b(?:to|through|thru)\b/iu.test(list.text);
  const named = (): Found | null => {
    const range = lists.find(isRange);
    if (range) return { cut: withLead(range, /\bfrom\s+$/iu), weekdays: daysIn(range.text) };
    const list = lists.find((l) => !BOUND.test(l.before));
    return list ? { cut: withLead(list, onDays), weekdays: daysIn(list.text) } : findCode(codes, true);
  };

  const week = find(text, EVERY_WEEK);
  if (week) {
    const found = named();
    if (found) return { ...found, cut: cutOf(week), more: [found.cut] };
    if (/\b(?:twice|\d|two|three|four|five)/i.test(week[0])) return { refusal: NO_DAYS };
    return { cut: cutOf(week), weekdays: [] };
  }

  const everyDay = find(text, `${EVERY}(?:day|(${PART}))${EDGE}(?!\\s+(?:is|of)\\b)`) ?? find(text, `\\bdaily${ENDS_THE_NAME}`)
    ?? new RegExp('\\b[Ee]veryday(?!\\s+\\p{Lu})', 'u').exec(text);
  if (everyDay) {
    const among = lists.find((list) => isRange(list) || (!BOUND.test(list.before) && /[-–]|\b(?:to|through|thru)\b/iu.test(list.text)));
    const found = among ? { cut: withLead(among, /\bfrom\s+$/iu), weekdays: daysIn(among.text) } : findCode(codes, true);
    if (found) return { ...found, cut: cutOf(everyDay), more: [found.cut], guarded: true };
    return { cut: cutOf(everyDay), weekdays: EVERY_DAY, guarded: true, partOfDay: everyDay[1] };
  }

  const nameEnds = new RegExp(`^(?:\\s+${PART}s)?${ENDS_THE_NAME}`, 'iu');
  const plural = lists.find((list) => isPlural(list) && !BOUND.test(list.before) && !isOfAName(list) && nameEnds.test(list.after));
  if (plural) return { cut: withLead(plural, onDays), weekdays: daysIn(plural.text), guarded: true };
  return findCode(codes);
}

const ONE_DAY = new RegExp(`\\b(?:${SINGULAR}(?!\\s+(?:prep|tutoring|practice)\\b)${EDGE}|today|tonight|tomorrow)\\b|${MONTH_DAY}`, 'iu');
const tidy = (text: string) => text.replace(/\s+/g, ' ').replace(/\s+,/g, ',').replace(/^[\s,;–-]+|[\s,;–-]+$/g, '').replace(/(?:\s+(?:and|on))+$/i, '');

const CLOCK_WORDS = /\b(?:\d[\d:]*\s*(?:[ap]\.?m?)?|noon|midnight|night|morning|evening|afternoon|at|from|to)\b/gi;
export const namesNothing = (rest: string) => !/\p{L}/u.test(rest.replace(CLOCK_WORDS, ''));

const DATE_WORDS = new RegExp(`\\b(?:${SINGULAR}s?|${MONTH})${EDGE}`, 'giu');

function stash() {
  const kept: string[] = [];
  return {
    put: (text: string) => String.fromCharCode(0xe000 + kept.push(text) - 1),
    show: (text: string) => text.replace(/(?:zqz)?([\ue000-\uf8ff])(?:zq)?/gi, (mark, at: string) => kept[at.charCodeAt(0) - 0xe000] ?? mark),
  };
}

const MOVES_SOMETHING = /^\W*(?:move|push|shift|switch|change|reschedule|bump|postpone|delay|swap)\b.*\bto\b/i;

export function readRepeat(typed: string, clock: Clock): RepeatReading | null {
  const said = typed.replace(/\s+/g, ' ');
  if (MOVES_SOMETHING.test(said)) return null;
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
  if (bounds.refusal) return { refusal: bounds.refusal };

  const dayWord = NAMES[found.weekdays[0] ?? 0];
  const cuts = [...days, ...bounds.cuts].sort((a, b) => a.start - b.start);
  const hidden = stash();
  const keep = (kept: string) => (found.weekdays.length ? kept.replace(DATE_WORDS, (word, ...at) => (new RegExp(`^${MONTH_DAY}`, 'iu').test(kept.slice(at[0])) ? word : `zqz${hidden.put(word)}zq`)) : kept);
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
  if (found.guarded && namesNothing(hidden.show(rest))) return found.isClear ? { refusal: NO_NAME } : null;
  return {
    weekdays: found.weekdays.filter((day) => !skipped.includes(day)),
    start: bounds.start,
    until: bounds.until,
    lasts: bounds.lasts,
    partOfDay,
    rest,
    restOnDay: without(found.weekdays.length ? onDay : bareHour),
    dayWord,
    show: hidden.show,
  };
}

export function firstDay(weekdays: number[], from: string, time: string | null, { now, tz }: Pick<Clock, 'now' | 'tz'>): string {
  const today = utcToZoned(now, tz);
  const isGone = from <= today.date && time !== null && time < today.time;
  const start = isGone ? addDays(today.date, 1) : from < today.date ? today.date : from;
  return dateRange(start, addDays(start, 6)).find((date) => !weekdays.length || weekdays.includes(weekdayOf(date))) ?? start;
}

const JOIN = '(?:\\s*[,&]\\s*(?:and\\s+)?|\\s+and\\s+)';
const A_TIME = '\\d{1,2}(?::\\d\\d)?\\s*(?:[ap]\\.?m?\\.?)?(?:\\s*(?:-|–|to)\\s*\\d{1,2}(?::\\d\\d)?\\s*(?:[ap]\\.?m?\\.?)?)?';
const HAS_TIME = /\d\s*[ap]\.?m?\b|:\d\d|\bat\s+\d|\d\s*$/i;
const HELD_ITEMS = `(?:${ITEM}(?:[\\ue000-\\uf8ff]${ITEM})*|(?:${Object.keys(CODES).join('|')})${EDGE})`;
const SECOND_TIME = new RegExp(`${JOIN}(?:(?:(?:on|every)\\s+)?${HELD_ITEMS}\\s*,?\\s*(?:(?:at|@|from)\\s*)?${A_TIME}|(?:at\\s+)?${A_TIME}(?:\\s+(?:on\\s+)?${HELD_ITEMS})?)(?=\\s*(?:$|[^\\p{L}\\s\\d]|${AFTER_WORDS}|and\\b))`, 'iu');
const SKIPPED_DATE = `\\b(?:except|not|besides|skip(?:ping)?)\\s+(?:for\\s+|on\\s+)?(?:${MONTH_DAY}|${UNKNOWN_END})`;
const NEXT_NAME = new RegExp(`^\\s+(?!${AFTER_WORDS}|(?:and|${PART})(?![\\p{L}]))\\p{L}`, 'iu');

const isNextRequest = (list: DayList) =>
  new RegExp(`^${ITEM}\\s*,\\s*${ITEM}$`, 'iu').test(list.text) && NEXT_NAME.test(list.after) && /\p{L}/u.test(list.before.replace(LEAD, ''));

export function holdDayLists(typed: string): { held: string; restore: (piece: string) => string; refusal?: string } {
  const text = typed.replace(/\s+/g, ' ');
  const none = { held: typed, restore: (piece: string) => piece };
  const { text: spelledOut, typedAt } = spelled(text);
  const skip = find(spelledOut, SKIPPED_DATE);
  if (isDoneSentence(skip ? blank(spelledOut, [cutOf(skip)]) : text) || !findWeekdays(spelledOut)) return none;
  if (skip) return { ...none, refusal: SKIPS_A_DATE };

  const isWeekly = !!find(spelledOut, EVERY_WEEK);
  const held = matches(spelledOut, LIST).filter((list) => (isWeekly || LEAD.test(list.before) || isPlural(list)) && !isNextRequest(list));
  const joins = [
    ...held.flatMap((list) => matches(list.text, '(?:\\s|,|&|\\band\\b)+').map((join) => ({ start: list.start + join.start, end: list.start + join.end }))),
    ...matches(spelledOut, '\\s*,\\s*(?=(?:ends|ending|until|till|til|starting)\\s)'),
  ].sort((a, b) => a.start - b.start);
  const { put, show } = stash();
  let out = '';
  let at = 0;
  for (const { start, end } of joins) {
    out += text.slice(at, typedAt[start]) + put(text.slice(typedAt[start], typedAt[end]));
    at = typedAt[end];
  }
  out += text.slice(at);
  const { text: heldText } = spelled(out);
  const second = SECOND_TIME.exec(heldText);
  if (find(heldText, `${EVERY}${PART}${JOIN}(?:every\\s+)?${PART}${EDGE}`)) return { ...none, refusal: TWO_REPEATS };
  if (second && HAS_TIME.test(heldText.slice(0, second.index))) return { ...none, refusal: TWO_REPEATS };
  return { held: out, restore: show };
}
