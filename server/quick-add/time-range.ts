import type { ParsedResult } from 'chrono-node';
import { pad } from '../../shared/time.js';

const DAY = 1440;
const HALF_DAY = DAY / 2;
const MORNING_BEGINS = 6 * 60;
const EVENING_BEGINS = 18 * 60;
const OVERNIGHT_MAX = 20 * 60;
const MOST_OF_A_YEAR = 300 * DAY;

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const NUMBER = '\\d{1,2}(?:st|nd|rd|th)?';
const WEEKDAY = '(?:sun|mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?)(?:day)?';
const NAMED = `\\b(?:today|tonight|tomorrow|(?:next|following)\\s+(?:day|morning|afternoon)|${WEEKDAY}|${MONTH}\\s+${NUMBER}|${NUMBER}\\s+(?:of\\s+)?${MONTH}|\\d{1,2}(?:st|nd|rd|th)|\\d{1,2}/\\d{1,2})(?![\\p{L}\\d])`;
const NAMED_DAYS = new RegExp(`${NAMED}(?:(?:,|\\s|\\bon\\b|\\bthe\\b)+${NAMED})*`, 'giu');
const DATE_RANGE = new RegExp(`\\b${MONTH}\\s+${NUMBER}\\s*(?:-|–|to|through|thru)\\s*${NUMBER}(?!\\d|\\s*(?::|[ap]m?\\b))`, 'i');
const NEXT_DAY = /\b(?:next|following)\s+(?:day|morning|afternoon)\b/i;
const TO = '\\s*(?:-|–|\\b(?:to|until|till|through|thru)\\b)\\s*';
const TWELVE_WORD = '(?:noon|midday|midnight)';
const STARTS_AT_WORD = new RegExp(`\\b${TWELVE_WORD}(?=${TO}(?:\\d|${TWELVE_WORD}\\b))`, 'gi');
const ITEM_NUMBER_AND_DASH = '(?:^|[^\\d:])\\d{1,2}\\s+[-–]\\s+';
const ENDS_AT_WORD = new RegExp(`(?<=\\d\\s*(?:[ap]\\.?m?\\.?)?${TO})(?<!${ITEM_NUMBER_AND_DASH})${TWELVE_WORD}\\b`, 'gi');
const clockTime = (name: string) => `(?<${name}Hour>\\d{1,2})(?::(?<${name}Minute>\\d\\d))?(?![\\d:/])\\s*(?<${name}Half>[ap]\\.?m\\b\\.?|[ap]\\b)?`;
const TYPED_RANGE = new RegExp(`(?<![\\d:/-])${clockTime('start')}[^\\d]*?${TO}${clockTime('end')}(?!-\\d\\d)(?:(?<=:\\d\\d|[ap]\\.?m?\\.?)|(?!\\s*(?:of\\s+)?${MONTH}\\b(?!\\s+${NUMBER}(?!\\d|:|\\s*[ap]\\.?m))))`, 'gi');

export type TimeRange = { time: string | null; minutes: number | null; backwards: boolean; guessedWrong: boolean };

const asClockTime = (word: string) => (/midnight/i.test(word) ? '12am' : '12pm');
export const spellOutTwelve = (sentence: string) => sentence.replace(STARTS_AT_WORD, asClockTime).replace(ENDS_AT_WORD, asClockTime);
export const endsAtNoon = (sentence: string) => /(?:noon|midday)$/i.test(sentence.replace(STARTS_AT_WORD, asClockTime).match(ENDS_AT_WORD)?.[0] ?? '');

const clock = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
const monthDay = (c: ParsedResult['start']) => `${pad(c.get('month')!)}-${pad(c.get('day')!)}`;
const otherHalf = (minutes: number) => (minutes + HALF_DAY) % DAY;
const minuteOf = (c: ParsedResult['start']) => c.get('hour')! * 60 + (c.get('minute') ?? 0);
const namesSeveralDays = (sentence: string) => (sentence.match(NAMED_DAYS)?.length ?? 0) > 1 || DATE_RANGE.test(sentence) || NEXT_DAY.test(sentence);

const NIGHT = /\b(?:tonight|night|evening)\b/i;

type Reading = { from: number; to: number; minutes: number; literal: boolean };

function fitsPartOfDay({ from, to }: Reading, sentence: string): boolean {
  if (/\bmorning\b/i.test(sentence)) return from < HALF_DAY;
  if (NIGHT.test(sentence)) return from >= HALF_DAY || from < MORNING_BEGINS;
  return !/\bafternoon\b/i.test(sentence) || [from, to].some((time) => time >= HALF_DAY && time < EVENING_BEGINS);
}

type Typed = { hour: string; minute?: string; half?: string };
const isOn24HourClock = (times: Typed[]) => times.every(({ half }) => !half) && times.some(({ hour }) => Number(hour) === 0 || Number(hour) > 12);

function typedRange(text: string): { start: Typed; end: Typed } | null {
  const said = [...text.matchAll(TYPED_RANGE)].at(-1)?.groups;
  if (!said || Number(said.startHour) > 23 || Number(said.endHour) > 23) return null;
  return {
    start: { hour: said.startHour, minute: said.startMinute, half: said.startHalf },
    end: { hour: said.endHour, minute: said.endMinute, half: said.endHalf },
  };
}

function couldMean({ hour, minute, half }: Typed): number[] {
  const said = Number(hour) * 60 + Number(minute ?? 0);
  if (half) return [(said % HALF_DAY) + (/^p/i.test(half) ? HALF_DAY : 0)];
  return Number(hour) === 0 || Number(hour) > 12 ? [said] : [said, otherHalf(said)];
}

type Context = { sentence: string; afternoonHours: number; untilNoon: boolean };

export function readTimeRange({ text, start: s, end: e }: ParsedResult, { sentence, afternoonHours, untilNoon }: Context): TimeRange | null {
  if (!e?.isCertain('hour')) return null;
  const readStart = minuteOf(s) + afternoonHours * 60;
  const readMinutes = Math.round((e.date().getTime() - s.date().getTime()) / 60_000) - (e.isCertain('meridiem') ? afternoonHours * 60 : 0);
  const asRead = { minutes: readMinutes > 0 ? readMinutes : null, backwards: false, guessedWrong: false };
  if (!s.isCertain('hour')) return { ...asRead, time: null };
  const typed = typedRange(text);
  if (!typed || (readMinutes > 0 && namesSeveralDays(sentence))) {
    const wrappedAYear = readMinutes > MOST_OF_A_YEAR && monthDay(e) <= monthDay(s);
    return { ...asRead, time: clock(readStart), backwards: wrappedAYear };
  }

  const on24HourClock = isOn24HourClock([typed.start, typed.end]);
  const halfIsKnown = !on24HourClock && Number(typed.start.hour) !== 12 && s.isCertain('meridiem');
  const starts = halfIsKnown ? [readStart] : couldMean(typed.start);
  const meansMidnight = !untilNoon && NIGHT.test(sentence) && Number(typed.end.hour) === 12;
  const ends = [...couldMean(typed.end), ...(meansMidnight ? [Number(typed.end.minute ?? 0)] : [])];
  const isLiteral = (time: number, { hour, minute }: Typed) => !on24HourClock || !minute || Math.floor(time / 60) === Number(hour);
  const isLikely = (r: Reading) => starts.length === 1 || (fitsPartOfDay(r, sentence) && (r.from >= MORNING_BEGINS || r.to < HALF_DAY || untilNoon || on24HourClock));
  const isBackwards = ({ from, to, minutes }: Reading) =>
    to < from && !(minutes <= OVERNIGHT_MAX && (to < HALF_DAY || (to === HALF_DAY && (untilNoon || on24HourClock))));
  const [best] = starts
    .flatMap((from) => ends.map((to): Reading => ({
      from, to, minutes: (to - from + DAY) % DAY || DAY, literal: isLiteral(from, typed.start) && isLiteral(to, typed.end),
    })))
    .sort((a, b) =>
      Number(isLikely(b)) - Number(isLikely(a))
      || Number(isBackwards(a)) - Number(isBackwards(b))
      || Number(b.literal) - Number(a.literal)
      || a.minutes - b.minutes
      || Number(b.from === readStart) - Number(a.from === readStart));
  const lastsNoTime = best.minutes === DAY;
  return {
    time: clock(best.from),
    minutes: lastsNoTime ? null : best.minutes,
    backwards: !lastsNoTime && isBackwards(best),
    guessedWrong: best.from !== readStart,
  };
}
