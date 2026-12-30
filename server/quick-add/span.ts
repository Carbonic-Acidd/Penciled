import type { QuickAddParse } from '../../shared/quick-add.js';
import { addDays, todayIn, weekdayOf, zonedToUtc } from '../../shared/time.js';
import { dateReadings, isPastTense, normalizeWords, parseRule } from './parse-rule.js';

export type DateSpan = { from: string; to: string };

const WEEKDAY = '(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|wed|thurs|thur|thu|fri|sat)';
export const MONTH = '(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?';
const ORDINAL = '\\d{1,2}(?:st|nd|rd|th)';
const YEAR = '(?:,?\\s+\\d{4})?';
export const MONTH_DAY = `(?:${MONTH}\\s+(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\b${YEAR}|(?:the\\s+)?(?:${ORDINAL}|\\d{1,2})\\s+(?:of\\s+)?${MONTH}(?![\\p{L}])${YEAR}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?)`;
export const DAY = `(?:${MONTH_DAY}|(?:the\\s+)?${ORDINAL}\\b|(?:(?:next|last|this|coming)\\s+)?${WEEKDAY}\\b(?:,?\\s+(?:${MONTH_DAY}|(?:the\\s+)?${ORDINAL}\\b))?|today\\b|tonight\\b|tomorrow\\b|yesterday\\b)`;
const WHICH_WEEK = '(?:(?:of\\s+)?(next|this|last)\\s+week\\b)';
const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const WHOLE = '(?:(?:whole|entire)\\s+)?';

type Found = DateSpan & { start: number; end: number };
type Context = { text: string; now: Date; tz: string; today: string; past: boolean };
type Reader = (context: Context) => Found | null;

const match = (text: string, source: string) => new RegExp(source, 'iu').exec(text);
const located = (m: RegExpExecArray, span: DateSpan): Found => ({ ...span, start: m.index, end: m.index + m[0].length });
const sundayOf = (date: string) => addDays(date, -weekdayOf(date));
const weekFrom = (sunday: string): DateSpan => ({ from: sunday, to: addDays(sunday, 6) });
const weekOffset = (which: string) => (which.toLowerCase() === 'next' ? 7 : which.toLowerCase() === 'this' ? 0 : -7);
const pickReading = (spans: DateSpan[], { past, today }: Context): DateSpan | undefined => (past ? spans[0] : (spans.find((s) => s.to >= today) ?? spans[0]));

function firstOnOrAfter(from: string, fits: (date: string) => boolean): string | null {
  for (let i = 0; i <= 366; i++) {
    const date = addDays(from, i);
    if (fits(date)) return date;
  }
  return null;
}

const isOrdinalOnly = (day: string) => new RegExp(`^(?:the\\s+)?${ORDINAL}$|^\\d{1,2}$`, 'i').test(day);
const dayNumber = (day: string) => Number(day.match(/\d{1,2}/)?.[0]);

function endOfRange(from: string, day: string, { now, tz }: Context): string | null {
  if (isOrdinalOnly(day)) return firstOnOrAfter(from, (d) => Number(d.slice(8)) === dayNumber(day));
  const read = dateReadings(day, zonedToUtc(from, '12:00', tz), tz)[0] ?? dateReadings(day, now, tz)[0];
  if (!read) return null;
  if (read >= from) return read;
  if (new RegExp(`^(?:(?:next|this|coming|last)\\s+)?${WEEKDAY}$`, 'i').test(day)) return firstOnOrAfter(from, (d) => weekdayOf(d) === weekdayOf(read));
  return firstOnOrAfter(from, (d) => d.slice(5) === read.slice(5));
}

function rangeSpans(first: string, last: string, week: string | undefined, context: Context): DateSpan[] {
  const { now, tz, today } = context;
  if (week) {
    const sunday = addDays(sundayOf(today), weekOffset(week));
    const read = dateReadings(first, zonedToUtc(sunday, '12:00', tz), tz)[0];
    if (!read) return [];
    const from = addDays(sunday, weekdayOf(read));
    const to = endOfRange(from, last, context);
    return to ? [{ from, to }] : [];
  }
  if (isOrdinalOnly(first) && new RegExp(MONTH_DAY, 'iu').test(last)) {
    return dateReadings(last, now, tz).flatMap((to) => {
      for (let i = 0; i <= 62; i++) {
        const from = addDays(to, -i);
        if (Number(from.slice(8)) === dayNumber(first)) return [{ from, to }];
      }
      return [];
    });
  }
  return dateReadings(first, now, tz).flatMap((read) => {
    const from = context.past && new RegExp(`^${WEEKDAY}$`, 'i').test(first) && read >= today ? addDays(read, -7) : read;
    const to = endOfRange(from, last, context);
    return to ? [{ from, to }] : [];
  });
}

const weekOf: Reader = (context) => {
  const m = match(context.text, `\\b(?:(?:all\\s+(?:of\\s+)?)?(?:(?:the|this|that)\\s+)?${WHOLE})?week\\s+of\\s+(${DAY})`);
  if (!m) return null;
  const span = pickReading(dateReadings(m[1], context.now, context.tz).map((d) => weekFrom(sundayOf(d))), context);
  return span ? located(m, span) : null;
};

const range: Reader = (context) => {
  const end = `(${DAY}|(?<=${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\s*(?:-|–|to|through|thru)\\s*)\\d{1,2}(?!\\d|\\s*(?:[:ap]|h)))`;
  const joined = `(?:\\bfrom\\s+)?(?<![\\p{L}\\p{N}/])(${DAY})\\s*(?:\\bthrough\\b|\\bthru\\b|\\bto\\b|\\btill\\b|\\buntil\\b|-|–)\\s*${end}`;
  const between = `\\bbetween\\s+(${DAY})\\s+and\\s+${end}`;
  for (const source of [joined, between]) {
    const m = match(context.text, `(?:${WHICH_WEEK}\\s+)?(?:${source})(?:\\s+${WHICH_WEEK})?`);
    if (!m) continue;
    const span = pickReading(rangeSpans(m[2], m[3], m[1] ?? m[4], context), context);
    if (span && span.from < span.to) return located(m, span);
  }
  return null;
};

const nextDays: Reader = ({ text, today }) => {
  const m = match(text, `\\bnext\\s+(\\d{1,3}|${Object.keys(NUMBERS).join('|')})\\s+days\\b`);
  if (!m) return null;
  const count = NUMBERS[m[1].toLowerCase()] ?? Number(m[1]);
  return count > 1 ? located(m, { from: today, to: addDays(today, count - 1) }) : null;
};

const namedWeek = (m: RegExpExecArray | null, { text }: Context, span: DateSpan): Found | null => {
  if (!m) return null;
  const namesOneDay =
    new RegExp(`\\b${WEEKDAY}\\s+(?:(?:of|on)\\s+)?$`, 'i').test(text.slice(0, m.index)) ||
    new RegExp(`^\\s+(?:on\\s+)?${WEEKDAY}\\b`, 'i').test(text.slice(m.index + m[0].length));
  return namesOneDay ? null : located(m, span);
};

const restOfWeek: Reader = (context) => {
  const m = match(context.text, `\\b(?:the\\s+)?rest\\s+of\\s+(?:the|this)\\s+week\\b`);
  return m ? located(m, { from: context.today, to: addDays(sundayOf(context.today), 6) }) : null;
};

const relativeWeek: Reader = (context) => {
  const sunday = sundayOf(context.today);
  const possessive = "(?:['’]s\\b)?";
  const afterNext = match(context.text, `\\b(?:the\\s+)?week\\s+after\\s+next\\b${possessive}`);
  if (afterNext) return namedWeek(afterNext, context, weekFrom(addDays(sunday, 14)));
  const lead = `(?:all\\s+(?:of\\s+)?)?(?:the\\s+)?${WHOLE}`;
  const other = match(context.text, `\\b${lead}(next|last|past)\\s+${WHOLE}week\\b${possessive}`);
  if (other) return namedWeek(other, context, weekFrom(addDays(sunday, weekOffset(other[1]))));
  const current = match(
    context.text,
    `\\b(?:all\\s+(?:of\\s+)?(?:(?:this|the)\\s+)?${WHOLE}|(?:(?:the|this)\\s+)?(?:whole|entire)\\s+|this\\s+)week\\b${possessive}`,
  );
  return namedWeek(current, context, weekFrom(sunday));
};

const weekend: Reader = (context) => {
  const m = match(context.text, `\\b(?:all\\s+)?(?:(?:the|this)\\s+)?${WHOLE}(?:(?<=this\\s+|the\\s+|all\\s+|whole\\s+|entire\\s+)|(next|last|this)\\s+)weekend\\b`);
  if (!m) return null;
  const saturday = addDays(sundayOf(addDays(context.today, -1)), 6 + weekOffset(m[1] ?? 'this'));
  return namedWeek(m, context, { from: saturday, to: addDays(saturday, 1) });
};

const READERS: Reader[] = [weekOf, range, nextDays, restOfWeek, relativeWeek, weekend];

function readWords(typed: string) {
  let normalized = '';
  const words = typed.split(/([\p{L}\p{N}]+)/u).map((word) => {
    const start = normalized.length;
    normalized += normalizeWords(word);
    return { word, start, end: normalized.length };
  });
  const typedIndex = (index: number) => {
    let offset = 0;
    for (const { word, start, end } of words) {
      if (index < end) return offset + Math.min(index - start, word.length);
      offset += word.length;
    }
    return offset;
  };
  return { normalized, typedIndex };
}

export function readSpan(text: string, now: Date, tz: string): (DateSpan & { rest: string }) | null {
  const { normalized, typedIndex } = readWords(text);
  const context: Context = { text: normalized, now, tz, today: todayIn(tz, now), past: isPastTense(text) };
  for (const read of READERS) {
    const found = read(context);
    if (!found) continue;
    const before = text.slice(0, typedIndex(found.start)).replace(/(?:\s*\b(?:for|on|during|over|in|the))+\s*$/i, '');
    const rest = `${before} ${text.slice(typedIndex(found.end))}`.replace(/\s+/g, ' ').trim();
    return { from: found.from, to: found.to, rest };
  }
  return null;
}

const EVERY = /\b(?:all|every|whole|entire|classes|clases|lectures|labs|recitations|sections|seminars|meetings)\b/i;

export function readRule(text: string, now: Date, tz: string): QuickAddParse {
  const every = EVERY.test(normalizeWords(text)) ? { every: true } : {};
  const parse = parseRule(text, now, tz);
  if (parse.refusal) return parse;
  const span = readSpan(text, now, tz);
  if (span) {
    const rest = parseRule(span.rest, now, tz);
    if (rest.intent === 'done') return { ...rest, date: span.from, until: span.to, ...every };
  }
  return parse.intent === 'done' ? { ...parse, ...every } : parse;
}
