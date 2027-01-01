import * as chrono from 'chrono-node';
import { pad } from '../../shared/time.js';

const WEEKDAY = '(?:(?:sun|mon|tues|wednes|thurs|fri|satur)day|sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)';
const RELATIVE_DAY = `(?:${WEEKDAY}|today|tonight|tomorrow)`;
const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sept?|oct|nov|dec)[a-z]*\\.?';
const CALENDAR_DATE = `(?:${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?|\\d{1,2}(?:st|nd|rd|th))`;
const PART_OF_DAY = '(?:\\s+(?:night|morning|afternoon|evening))?';
const NAMED_DAY = `(?:${RELATIVE_DAY}|${CALENDAR_DATE})${PART_OF_DAY}`;
const NOT_WORD = '(?![\\p{L}\\d])';
const AFTER_TIME = `(?=\\s*(?:$|[,;.!?)]|@|(?:with|w|at|until|till|${RELATIVE_DAY}|(?:for|on|in)(?!\\s+(?:[$\\d]|one\\b|a\\b)))${NOT_WORD}))`;
const MERIDIEM = `(?:[ap]\\.?m\\.?${NOT_WORD})`;
const HOUR = '(?:1[0-2]|0?[1-9])';
const NUMBER_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const NUMBER_WORD = `(?:${NUMBER_WORDS.join('|')})`;
const MINUTE_WORD = '(?:fifteen|thirty|forty[\\s-]?five)';
const LEAD = '(?<lead>(?:\\bat\\s+|@\\s*))';
const BESIDE = `(?:${LEAD}|(?<=\\b${NAMED_DAY},?\\s+))`;

const hourOf = (said: string) => NUMBER_WORDS.indexOf(said.toLowerCase()) + 1 || Number(said);
const minuteWord = (said = '') => (/^fif/i.test(said) ? 15 : /^thi/i.test(said) ? 30 : /^for/i.test(said) ? 45 : 0);
const meridiemOf = (said = '') => said.toLowerCase().replaceAll('.', '');
const clockText = (hour: number, minute: number, half = '') => `${hour}${minute ? `:${pad(minute)}` : ''}${half}`;
const atTime = (lead: string | undefined, time: string) => `${lead && !lead.startsWith('@') ? lead : 'at '}${time}`;

type Groups = Record<string, string | undefined>;
type Rule = { pattern: string; write: (groups: Groups, before: string, coursework: boolean, said: string) => string | null };

function compact({ digits = '', lead }: Groups, before: string): string | null {
  const hour = Number(digits.slice(0, -2));
  const minute = Number(digits.slice(-2));
  if (hour > 23 || minute > 59 || minute % 5) return null;
  const isYear = !lead && /^(?:19|20)\d\d$/.test(digits) && new RegExp(`${CALENDAR_DATE}\\W*$`, 'iu').test(before);
  if (isYear) return null;
  if (digits.startsWith('0')) return atTime(lead, `${clockText(hour, minute)}am`);
  return atTime(lead, hour > 12 || !minute ? `${hour}:${pad(minute)}` : clockText(hour, minute));
}

const COUNTED = '(?:ch|chs|chapters?|hw|homework|psets?|problems?|pages?|pp?|read|sections?|units?|weeks?|lectures?|modules?|labs?|exercises?|questions?|ages|grades?|rooms?|groups?|score|won|lost|beat|for|of)';
const COUNTS = '(?:pages?|chapters?|problems?|questions?|people|ppl|days?|weeks?|months?|hours?|hrs?|h|minutes?|mins?|miles?|dollars|bucks|words)';
const EVENING = /\b(?:dinner|movie|concert|party|drinks|gala|game\s+night|show(?!\s+(?:up|and|me|my|the)\b))\b/i;
const MORNING = /\b(?:breakfast|brunch|morning|lunch)\b/i;

const ACTIVITY = /\b(?:work|shift|hours|study|studying|meeting|session|sesh|class|practice|tutoring|rehearsal|volunteer(?:ing)?|party|dinner|lunch|brunch|event|fair|interview|gym)\s*$/i;
const FOR_A_COUNT = /\bfor\s+(?:\d+|one|two|three|four|five|six)\b(?!\s*(?:hours?|hrs?|h\b|minutes?|mins?|m\b))/i;
const isEvening = (sentence: string) => EVENING.test(sentence) && !MORNING.test(sentence) && !/\bdue\b/i.test(sentence);

function range({ start = '', end = '', from }: Groups, before: string): string | null {
  const [a, b] = [start, end].map((time) => Number(time.split(':')[0]));
  if (a > 23 || b > 23 || start === end) return null;
  if (!from && new RegExp(`\\b${COUNTED}\\.?\\s*$`, 'i').test(before)) return null;
  const pm = isEvening(before) && a >= 5 && a < b && b <= 11 ? 'pm' : '';
  return `${from ?? ''}${start}${pm} to ${end}`;
}

const TYPED_TIME = '\\d{1,2}(?::[0-5]\\d)?';
const DASHED = `(?<start>${TYPED_TIME})\\s*[-–]\\s*(?<end>${TYPED_TIME})(?![\\p{L}\\d/:$%-]|\\.\\d|\\s*(?:${MERIDIEM}|${COUNTS}${NOT_WORD}))`;

const DUE_RIGHT_BEFORE = new RegExp(`\\bdue\\s+(?:(?:at|by|on|this|next|${NAMED_DAY})\\s+)*$`, 'i');

const RULES: Rule[] = [
  { pattern: `(?<from>\\bfrom\\s+)${DASHED}`, write: range },
  { pattern: `(?<=\\b${NAMED_DAY},?\\s+)${DASHED}${AFTER_TIME}`, write: range },
  {
    pattern: `(?<![\\p{L}\\d/:.$#-])${DASHED}(?=,?\\s+${NAMED_DAY}${NOT_WORD})`,
    write: (groups, before, coursework) => {
      const [a, b] = [groups.start, groups.end].map((time) => parseInt(time ?? '', 10));
      return !coursework && ((a > b && a >= 7) || ACTIVITY.test(before)) ? range(groups, before) : null;
    },
  },
  { pattern: `${BESIDE}(?<digits>\\d{3,4})${AFTER_TIME}`, write: compact },
  {
    pattern: `${LEAD}?\\b(?<part>half\\s+past|(?:a\\s+)?quarter\\s+(?:past|to))\\s+(?<hour>${NUMBER_WORD}|${HOUR})(?:\\s*(?<half>${MERIDIEM}))?${AFTER_TIME}`,
    write: ({ lead, part = '', hour = '', half }) => {
      const said = hourOf(hour);
      const back = /to$/i.test(part);
      const minute = back ? 45 : /half/i.test(part) ? 30 : 15;
      return atTime(lead, clockText(back ? said - 1 || 12 : said, minute, meridiemOf(half)));
    },
  },
  {
    pattern: `${LEAD}(?<hour>${NUMBER_WORD})(?!(?<=one)\\s+with\\b)(?:[\\s-]+(?<minute>${MINUTE_WORD}))?(?:\\s*(?<half>${MERIDIEM}))?${AFTER_TIME}`,
    write: ({ lead, hour = '', minute, half }) => atTime(lead, clockText(hourOf(hour), minuteWord(minute), meridiemOf(half))),
  },
  {
    pattern: `\\b(?<hour>${NUMBER_WORD})(?:[\\s-]+(?<minute>${MINUTE_WORD}))?\\s*(?<half>${MERIDIEM})${AFTER_TIME}`,
    write: ({ hour = '', minute, half }) => atTime(undefined, clockText(hourOf(hour), minuteWord(minute), meridiemOf(half))),
  },
  {
    pattern: `\\b(?<hour>${NUMBER_WORD})[\\s-]+(?<minute>${MINUTE_WORD})${AFTER_TIME}`,
    write: ({ hour = '', minute }) => atTime(undefined, clockText(hourOf(hour), minuteWord(minute))),
  },
  {
    pattern: `${BESIDE}(?<hour>1[3-9]|2[0-3])h(?<minute>[0-5]\\d)?${AFTER_TIME}`,
    write: ({ lead, hour = '', minute = '00' }) => atTime(lead, `${hour}:${minute}`),
  },
  {
    pattern: `(?:\\bat\\s+)?(?:(?:\\baround\\b|(?<=\\b(?:at|${NAMED_DAY})\\s+)about\\b|~)\\s*(?<hour>${HOUR})(?::(?<minute>[0-5]\\d))?(?:-?ish)?|(?<![\\p{L}\\d/:.$#-])(?<ishHour>${HOUR})(?::(?<ishMinute>[0-5]\\d))?-?ish)(?:\\s*(?<half>${MERIDIEM}))?${AFTER_TIME}`,
    write: ({ hour, minute, ishHour, ishMinute, half }) => atTime(undefined, clockText(Number(hour ?? ishHour), Number(minute ?? ishMinute ?? 0), meridiemOf(half))),
  },
  {
    pattern: `(?<=\\b${RELATIVE_DAY}${PART_OF_DAY}\\s+)(?<hour>${HOUR})${AFTER_TIME}`,
    write: ({ hour = '' }, _before, _coursework, said) => (FOR_A_COUNT.test(said) ? null : atTime(undefined, `${Number(hour)}`)),
  },
  { pattern: `(?<![\\d:])11:59(?!\\d|\\s*[ap]\\.?m)`, write: (_g, _before, coursework) => (coursework ? '11:59pm' : null) },
  { pattern: `\\bmidnight\\b`, write: (_g, before, coursework) => ((coursework ? /\bdue\b/i : DUE_RIGHT_BEFORE).test(before) ? '11:59pm' : null) },
  {
    pattern: `(?:(?<due>\\b(?:by|due)\\s+(?:by\\s+|at\\s+)?)(?:the\\s+)?)?\\b(?:eod|end\\s+of\\s+(?:the\\s+)?day)\\b`,
    write: ({ due }, _before, coursework) => (due ? `${due}11:59pm` : coursework ? '11:59pm' : null),
  },
];

const LEADING_WORDS = /^(?:(?:at|from|by|due)\s+|@\s*)+/i;

function rewrite(said: string, coursework: boolean, typed: string): { text: string; written: string[] } {
  const written: string[] = [];
  const text = RULES.reduce((sentence, { pattern, write }) => sentence.replace(new RegExp(pattern, 'giu'), (...args) => {
    const named = typeof args.at(-1) === 'object';
    const groups: Groups = named ? args.at(-1) : {};
    const offset: number = args.at(named ? -3 : -2);
    const time = write(groups, sentence.slice(0, offset), coursework, typed);
    if (time === null) return args[0];
    written.push(time);
    return time;
  }), said);
  return { text, written };
}

type Reading = { result?: Pick<chrono.ParsedResult, 'text' | 'index' | 'start'> };

const namesDay = ({ result }: Reading) => !!result && (result.start.isCertain('day') || result.start.isCertain('weekday'));

function besideDay(text: string, time: string, read: (sentence: string) => Reading): string[] {
  const rest = text.replace(time, ' ');
  const day = read(rest).result;
  if (!day) return [];
  const end = day.index + day.text.length;
  return namesDay(read(rest.slice(end))) ? [] : [`${rest.slice(0, end)} ${time}${rest.slice(end)}`];
}

export function readSpokenTimes<R extends Reading>(said: string, typed: string, coursework: boolean, read: (sentence: string) => R): R {
  const { text, written } = rewrite(said, coursework, typed);
  const asTyped = read(said);
  if (!written.length) return asTyped;
  const keeps = (heard: R) =>
    (namesDay(heard) || !namesDay(asTyped)) && written.every((time) => heard.result?.text.includes(time.replace(LEADING_WORDS, '')));
  const heard = read(text);
  if (keeps(heard)) return heard;
  const moved = written.length === 1 ? besideDay(text, written[0], read).map(read) : [];
  return moved.find(keeps) ?? asTyped;
}

const AMOUNT = '(?:\\d+(?:\\.\\d+)?|an?|one|two|three)';
const MINUTE_UNIT = '(?:minutes?|mins?)';
const HOURS = `(?<hours>${AMOUNT})\\s*(?:hours?|hrs?|h(?=\\d|${NOT_WORD}))(?:\\s*(?:and\\s+)?(?<extra>\\d{1,2})\\s*(?:${MINUTE_UNIT}|m))?`;
const LENGTH = new RegExp(
  `(?<!\\b(?:in|within|every|next|last|past|half|quarter|${MONTH})\\s+(?:(?:about|around|like|roughly|just|maybe|another|only)\\s+)*)(?<![\\p{L}\\d.:/$-])(?:for\\s+)?(?:${HOURS}|(?<minutes>\\d{1,3})\\s*${MINUTE_UNIT})${NOT_WORD}(?!\\s+(?:before|after|early|late|ago|from|away|and\\s+a)\\b)`,
  'iu',
);

const ENDS_A_LENGTH = new RegExp(`^\\s*(?:$|[,;.!?)@~]|\\d|(?:for|at|from|on|in|with|${RELATIVE_DAY}|${MONTH}|exam|test|quiz|midterm|final|session|block|shift|walk|nap|study)${NOT_WORD})`, 'iu');

export function spokenLength(text: string): { minutes: number; rest: string } | null {
  const m = text.match(LENGTH);
  if (!m?.groups) return null;
  const { hours, extra, minutes } = m.groups;
  const count = hours === undefined ? 0 : /^an?$/i.test(hours) ? 1 : hourOf(hours);
  const total = Math.round(count * 60 + Number(extra ?? minutes ?? 0));
  const isName = !/^for\s/i.test(m[0]) && !ENDS_A_LENGTH.test(text.slice((m.index ?? 0) + m[0].length));
  if (!(total > 0) || count > 12 || isName) return null;
  const rest = text.replace(m[0], ' ');
  const when = chrono.casual.parse(rewrite(rest, false, text).text);
  const saysWhen = when.some(({ start }) => (['hour', 'day', 'weekday'] as const).some((part) => start.isCertain(part)));
  return saysWhen ? { minutes: total, rest } : null;
}

export function halfDayOf(c: chrono.ParsedComponents, sentence: string): 0 | 12 {
  if (c.isCertain('meridiem')) return 0;
  const hour = c.get('hour')!;
  if (isEvening(sentence) && hour >= 5 && hour <= 11) return 12;
  if (/\bbreakfast\b/i.test(sentence) && !EVENING.test(sentence)) return 0;
  return hour >= 1 && hour <= 6 ? 12 : 0;
}
