import type { QuickAddParse } from '../../shared/quick-add.js';
import { addDays, todayIn, weekdayOf, zonedToUtc, type DaySpan } from '../../shared/time.js';
import { dateReadings, isPastTense, normalizeWords, parseRule } from './parse-rule.js';

export type DateSpan = DaySpan;

const WEEKDAY = '(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|wed|thurs|thur|thu|fri|sat)';
const MONTH = '(?:january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept|sep|oct|nov|dec)\\.?';
const ORDINAL = '\\d{1,2}(?:st|nd|rd|th)';
const YEAR = '(?:,?\\s+\\d{4})?';
const MONTH_DAY = `(?:${MONTH}\\s+(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\b${YEAR}|(?:the\\s+)?(?:${ORDINAL}|\\d{1,2})\\s+(?:of\\s+)?${MONTH}(?![\\p{L}])${YEAR}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?)`;
const DAY = `(?:${MONTH_DAY}|(?:the\\s+)?${ORDINAL}\\b|(?:(?:next|last|this|coming)\\s+)?${WEEKDAY}\\b(?:,?\\s+(?:${MONTH_DAY}|(?:the\\s+)?${ORDINAL}\\b))?|today\\b|tonight\\b|tomorrow\\b|yesterday\\b)`;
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
  const end = `(${DAY}|(?<=${MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?\\s*(?:-|–|to|through|thru)\\s*)\\d{1,2}(?!\\d|[ap]\\b|\\s*(?::|[ap]\\.?m\\b|h(?:rs?|ours?)?\\b)))`;
  const joined = `(?:\\bfrom\\s+)?(?<![\\p{L}\\p{N}/])(${DAY})\\s*(?:\\bthrough\\b|\\bthru\\b|\\bto\\b|\\btill\\b|\\buntil\\b|-|–)\\s*${end}`;
  const between = `\\bbetween\\s+(${DAY})\\s+and\\s+${end}`;
  for (const source of [joined, between]) {
    const m = match(context.text, `(?:${WHICH_WEEK}\\s+)?(?:${source})(?:,?\\s+(20\\d\\d)\\b)?(?:\\s+${WHICH_WEEK})?`);
    if (!m) continue;
    const span = pickReading(rangeSpans(m[2], m[3], m[1] ?? m[5], context), context);
    if (span && span.from < span.to && (!m[4] || span.to.startsWith(m[4]))) return located(m, span);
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

type ReadOptions = { readers?: Reader[]; past?: boolean };
type FoundSpan = DateSpan & { rest: string; before: string; after: string };

function findSpan(text: string, now: Date, tz: string, { readers = READERS, past = isPastTense(text) }: ReadOptions = {}): FoundSpan | null {
  const { normalized, typedIndex } = readWords(text);
  const context: Context = { text: normalized, now, tz, today: todayIn(tz, now), past };
  for (const read of readers) {
    const found = read(context);
    if (!found) continue;
    const before = text.slice(0, typedIndex(found.start)).replace(/(?:\s*\b(?:for|on|during|over|in|the))+\s*$/i, '');
    const after = text.slice(typedIndex(found.end));
    const rest = `${before} ${after}`.replace(/\s+/g, ' ').trim();
    return { from: found.from, to: found.to, rest, before, after };
  }
  return null;
}

const EVERY = /\b(?:all|every|whole|entire|classes|clases|lectures|labs|recitations|sections|seminars|meetings)\b/i;

export function readSpan(text: string, now: Date, tz: string): (DateSpan & { rest: string }) | null {
  const span = findSpan(text, now, tz);
  return span && { from: span.from, to: span.to, rest: span.rest };
}

const ALL_DAY = /\ball[\s-]day(?:\s+long)?\b/i;
export const EACH_DAY = /\b(?:every\s*day|each\s+day|daily)\b/i;
const WHOLE_STRETCH = /\b(?:all|whole|entire)\s+(?:of\s+)?(?:(?:the|this|next|last|coming)\s+)?(?:week|weekend)\b|\bfor\s+the\s+next\s+\S+\s+days\b/i;
const SOME_TIME_IN = /\bbetween\b|\bdue\b/i;

const CLOCK = '(?:\\d{1,2}(?::\\d\\d)?\\s*[ap]\\.?m?\\b\\.?|\\d{1,2}:\\d\\d|noon|midnight)';
const ENDS_WITH_CLOCK = new RegExp(`\\b${CLOCK}\\s*$`, 'i');
const STARTS_WITH_CLOCK = new RegExp(`^[\\s,]*(?:at\\s+)?${CLOCK}`, 'i');
const isOneLongEvent = ({ before, after }: FoundSpan) => ENDS_WITH_CLOCK.test(before) && STARTS_WITH_CLOCK.test(after);
const isAddress = ({ before }: FoundSpan) => /\bat\s*$/i.test(before);
const BARE_HOURS = /(?<!\b(?:chapters?|ch|pages?|pp|problems?|questions?|exercises?|sections?|units?|lectures?|weeks?|hw|homeworks?|labs?|rooms?)\.?\s*)(?<![\d/-])\b(1[0-2]|[1-9])\s*[-–]\s*(1[0-2]|[1-9])\b(?![\d/:-])/i;

function readDays(text: string, now: Date, tz: string): QuickAddParse | null {
  const saysAllDay = ALL_DAY.test(text);
  const namesEveryDay = saysAllDay || EACH_DAY.test(text) || WHOLE_STRETCH.test(text);
  const plain = text.replace(ALL_DAY, ' ').replace(EACH_DAY, ' ').replace(/\s+/g, ' ').trim();
  const span = SOME_TIME_IN.test(text) ? null : findSpan(plain, now, tz, { readers: namesEveryDay ? READERS : [range], past: false });
  if (span ? isOneLongEvent(span) || isAddress(span) : !saysAllDay) return null;
  const said = (span?.rest ?? plain).replace(/\s+[,;]\s*/g, ' ');
  const rest = parseRule(span ? said.replace(BARE_HOURS, '$1 to $2') : said, now, tz);
  if (rest.intent !== 'add') return null;
  const timed = rest.time !== null || rest.durationMinutes !== null;
  if (!span) return timed ? null : { ...rest, date: rest.date ?? todayIn(tz, now), allDay: true };
  const today = todayIn(tz, now);
  const date = span.from < today && span.to >= today ? today : span.from;
  return { ...rest, date, until: span.to, ...(timed ? {} : { allDay: true }) };
}

export function readRule(text: string, now: Date, tz: string): QuickAddParse {
  const every = EVERY.test(normalizeWords(text)) ? { every: true } : {};
  const parse = parseRule(text, now, tz);
  if (parse.refusal) return parse;
  const span = readSpan(text, now, tz);
  if (span) {
    const rest = parseRule(span.rest, now, tz);
    if (rest.intent === 'done') return { ...rest, date: span.from, until: span.to, ...every };
  }
  return parse.intent === 'done' ? { ...parse, ...every } : (readDays(text, now, tz) ?? parse);
}
