import type { ParsedResult } from 'chrono-node';
import { addDays, weekdayOf } from '../../shared/time.js';

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const ANY_WEEKDAY = `(?:${WEEKDAYS.join('|')}|sun|mon|tues?|wed|thur?s?|fri|sat)`;

const SHORT_WEEKDAY = /^(?:sun|mon|wed|fri|sat)$/i;
const LOOKALIKE = /(?<![\p{L}\p{N}/-])(?:april|may|june|march|august|jan|sun|sat|wed|fri|mon)(?![\p{L}\p{N}])/giu;
const NAMED_AFTER_A_WEEKDAY = /\b(?:black friday|cyber monday|taco tuesday|trivia tuesday|giving tuesday|fat tuesday|wine wednesday|thirsty thursday|super bowl sunday|selection sunday)\b/gi;
const SAYS_WHO = /\b(?:with|w|call|text|meet|facetime|email)\s*\/?\s+$/i;
const PERSON = /^(?:april|may|june|august|jan)$/i;
const SAYS_WHEN = /(?:\b(?:in|on|next|this|last|until|till|by|due|from|since|of|through|thru|to|every|before|after)\s+|[-–]\s*)$/i;
const DATE_GOES_ON = new RegExp(
  `^(?:\\s*(?:[^\\p{L}\\s'’]|$)|\\s+(?:(?:at|from|in|on|by|to|till|until|thru|through|am|pm|noon|midnight|morning|afternoon|evening|night|and|or|next|this|every|week|with)\\b|${MONTH}\\.?\\s*\\d))`,
  'iu',
);
const LIST_GOES_ON = new RegExp(`^[\\s,/&-]+(?:and\\s+)?${ANY_WEEKDAY}\\b`, 'i');
const POSSESSIVE = /^['’]s\b/i;

const FIRM_DAY = new RegExp(
  `\\b(?:today|tonight|tomorrow|${WEEKDAYS.join('|')}|(?:sun|mon|wed|fri|sat)(?=\\s*(?:\\d|$|at\\b|noon\\b|night\\b))|${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}\\s+${MONTH}|\\d{1,2}/\\d{1,2}|the\\s+\\d{1,2}(?:st|nd|rd|th))\\b`,
  'gi',
);
const ONLY_MENTIONED = /\b(?:for|before|after|about|of|re)\s+(?:the\s+)?$/i;
const DEADLINE = /\b(?:by|due)\s+(?:on\s+)?$/i;

const hide = (word: string) => `${word[0]}q${word.slice(2)}`;

function namesAnotherDay(text: string, from: number, to: number, deadlinesCount = true): boolean {
  return [...text.matchAll(FIRM_DAY)].some(({ index, 0: day }) =>
    (index + day.length <= from || index >= to)
    && !ONLY_MENTIONED.test(text.slice(0, index))
    && (deadlinesCount || !DEADLINE.test(text.slice(0, index)))
    && !POSSESSIVE.test(text.slice(index + day.length)));
}

function isName(text: string, word: string, from: number): boolean {
  const before = text.slice(0, from);
  const after = text.slice(from + word.length);
  if (new RegExp(`^\\.?\\s*\\d`).test(after) || /\d(?:st|nd|rd|th)?\s+(?:of\s+)?$/i.test(before)) return false;
  if (/\bthe\s+$/i.test(before) || (PERSON.test(word) && (SAYS_WHO.test(before) || POSSESSIVE.test(after)))) return true;
  if (SAYS_WHEN.test(before) || DATE_GOES_ON.test(after) || (SHORT_WEEKDAY.test(word) && LIST_GOES_ON.test(after))) return false;
  return namesAnotherDay(text, from, from + word.length, !SHORT_WEEKDAY.test(word));
}

export function hideNames(text: string): string {
  const phrasesHidden = text.replace(NAMED_AFTER_A_WEEKDAY, (phrase, from: number) => {
    if (!namesAnotherDay(text, from, from + phrase.length)) return phrase;
    const day = phrase.lastIndexOf(' ') + 1;
    return phrase.slice(0, day) + hide(phrase.slice(day));
  });
  return phrasesHidden.replace(LOOKALIKE, (word, from: number) => (isName(phrasesHidden, word, from) ? hide(word) : word));
}

const CLOCK = /\d\s*[ap]\.?m?\b|\d:\d\d|\bnoon\b|\bmidnight\b|^(?:at|@)\s*\d{1,2}$/i;
const TIME_LEAD = /(?:\b(?:at|from|around)|@)\s*$/i;
const TIED_TO_TIME = /\b(?:before|after|by|until|till)\s*$/i;
const STARTS_ANOTHER = /(?:;|&|\b(?:and|then|but|or)\b)\s*(?:(?:at|from|on)\s+)?$/i;

function startsAnotherThing(text: string, day: ParsedResult, time: ParsedResult): boolean {
  const second = day.index > time.index ? day : time;
  const before = text.slice(0, second.index);
  const goesOnAfterTheDay = second === day && /\S/.test(text.slice(day.index + day.text.length));
  return STARTS_ANOTHER.test(before) || (goesOnAfterTheDay && /,\s*$/.test(before));
}

const isDayAlone = ({ start, end }: ParsedResult) => !end && !start.isCertain('hour') && (start.isCertain('day') || start.isCertain('weekday'));
const isTimeAlone = ({ start, text }: ParsedResult) =>
  start.isCertain('hour') && !start.isCertain('day') && !start.isCertain('weekday') && !start.isCertain('month') && !/^in\b/i.test(text) && CLOCK.test(text);

export function joinDayAndTime(text: string, readAll: (text: string) => ParsedResult[]): string {
  const results = readAll(text);
  const day = results.find(isDayAlone);
  const time = results.find(isTimeAlone);
  if (results.length !== 2 || !day || !time) return text;
  const beforeTime = text.slice(0, time.index);
  const afterDay = text.slice(day.index + day.text.length);
  if (startsAnotherThing(text, day, time) || TIED_TO_TIME.test(beforeTime) || ONLY_MENTIONED.test(text.slice(0, day.index)) || POSSESSIVE.test(afterDay)) return text;
  const said = /^(?:at|from|@)/i.test(time.text) ? time.text : `at ${time.text}`;
  const edits = [
    { from: beforeTime.replace(TIME_LEAD, '').length, to: time.index + time.text.length, put: ' ' },
    { from: day.index + day.text.length, to: day.index + day.text.length, put: ` ${said} ` },
  ].sort((a, b) => b.from - a.from);
  const joined = edits.reduce((out, { from, to, put }) => out.slice(0, from) + put + out.slice(to), text).replace(/\s+/g, ' ').trim();
  return readAll(joined).length === 1 ? joined : text;
}

const COUNTS: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const COUNT = `${Object.keys(COUNTS).join('|')}|\\d{1,2}`;
const WEEKS_FROM = new RegExp(
  `(?:\\b(${COUNT})\\s+weeks?|(?<!\\b(?:next|this|last|the|per|every|each|eleven|twelve|\\d+)\\s+)\\bweek)\\s+from\\s+(today|tomorrow|${WEEKDAYS.join('|')})\\b(?!\\s*(?:-|to\\b|through\\b))`,
  'gi',
);
const DAY_AFTER_TOMORROW = /\b(?:the\s+)?day\s+after\s+tomorrow\b/gi;

const spellDate = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' });

export function pinDayPhrases(text: string, today: string): string {
  const daysAhead = (day: string) => {
    if (day === 'today') return 0;
    return day === 'tomorrow' ? 1 : (WEEKDAYS.indexOf(day) - weekdayOf(today) + 7) % 7;
  };
  return text
    .replace(DAY_AFTER_TOMORROW, () => spellDate(addDays(today, 2)))
    .replace(WEEKS_FROM, (_phrase, count: string | undefined, day: string) => {
      const weeks = count ? (COUNTS[count.toLowerCase()] ?? Number(count)) : 1;
      return spellDate(addDays(today, daysAhead(day.toLowerCase()) + 7 * weeks));
    });
}
