import { addDays, weekdayOf, zonedToUtc } from '../../shared/time.js';
import { dateReadings } from './parse-rule.js';
import { DAY, MONTH, MONTH_DAY } from './span.js';

export type Lasts = { days: number } | { months: number };
export type Clock = { now: Date; tz: string; semesterEnd: string | null };
export type Cut = { start: number; end: number };

export const EDGE = '(?![\\p{L}\\d’\'])';
const COUNTS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, couple: 2 };
const COUNT = `(?:\\d{1,3}|${Object.keys(COUNTS).join('|')})`;
const TERM = '(?:semester|sem|term|quarter)';
const ON_DAY = `(?:${DAY})(?!\\s*(?:[ap]\\.?m|:\\d))`;
export const IN_MONTH = `(?:${MONTH})(?![\\p{L}\\d])`;
const UNTIL = "(?:(?:\\b(?:from\\s+)?now\\s+)?['’]?\\b(?:until|till|til|through|thru|up\\s+to|ending(?:\\s+(?:on|in))?|ends(?:\\s+(?:on|in))?))\\s+";
const DASH_TO_DATE = `(?<=[ap]m?\\s*)[-–]\\s*(?=${MONTH_DAY})`;
const START = '\\b(?:starting|start|starts|beginning|begins|from|as\\s+of)\\s+(?:on\\s+|in\\s+)?';
export const UNKNOWN_END = '(?:the\\s+)?(?:(?:spring|fall|winter|summer|thanksgiving|christmas|reading|midterms?)(?:\\s+(?:break|week))?|break|graduation|commencement|easter|halloween|new\\s+year[’\']?s?|next\\s+(?:semester|term|year))(?![\\p{L}])';

const UNREADABLE = `\\b(?:until|till|til)\\s+(?!(?:late|close|dawn|noon|midnight)(?![\\p{L}]))\\p{L}|${START}(?:${UNKNOWN_END})|\\b(?:after|before|by)\\s+(?:${MONTH_DAY}|${IN_MONTH})`;

const NO_END = 'Couldn’t tell those dates, so nothing was added. Say one like “until May 1”.';

export const find = (text: string, source: string) => new RegExp(source, 'iu').exec(text);
export const cutOf = (m: RegExpExecArray): Cut => ({ start: m.index, end: m.index + m[0].length });

const RECENT = 30;

function readDay(said: string, from: string, tz: string, isEnd = false): string | null {
  const readings = dateReadings(said, zonedToUtc(from, '12:00', tz), tz);
  const isRecent = (date: string) => date >= addDays(from, -RECENT) && find(said, MONTH_DAY) && !(isEnd && date.slice(0, 4) < from.slice(0, 4));
  const nearest = readings.find((date) => date >= from || isRecent(date));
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

export function readBounds(text: string, today: string, { tz, semesterEnd }: Clock): Bounds {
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
  if (next) {
    const isThrough = !/until|till|til/i.test(next[0]);
    return cutTo(next, /week/i.test(next[1]) ? addDays(saturdayOf(from), isThrough ? 7 : 0) : isThrough ? lastOfMonth(addDays(lastOfMonth(from), 1)) : lastOfMonth(from));
  }
  const day = readUntil(`(${ON_DAY})`);
  if (day) {
    const until = readDay(day[1], from, tz, true);
    return until ? cutTo(day, until) : { ...bounds, refusal: NO_END };
  }
  const month = readUntil(`(${IN_MONTH})`);
  if (month) {
    const first = firstOfMonth(month[1], from);
    const isWhole = /through|thru|\bto\b|[-–]|\band\b|end/i.test(month[0].slice(0, -month[1].length)) || first.slice(0, 7) === from.slice(0, 7);
    return cutTo(month, isWhole ? lastOfMonth(first) : addDays(first, -1));
  }
  if (find(text, UNREADABLE)) return { ...bounds, refusal: NO_END };

  const length = find(text, `\\b(?:for\\s+(?:the\\s+)?(?:next\\s+)?(?=(?:${COUNT}\\s+)?(?:more\\s+)?\\p{L})|(?=\\d))(${COUNT})?\\s*(?:more\\s+|of\\s+)?(day|week|wk|month|year)s?${EDGE}`);
  if (length) {
    const count = length[1] ? COUNTS[length[1].toLowerCase()] ?? Number(length[1]) : 1;
    const unit = length[2].toLowerCase();
    const lasts = unit === 'day' ? { days: count } : unit === 'month' ? { months: count } : unit === 'year' ? { months: 12 * count } : { days: 7 * count };
    return count > 0 ? cutTo(length, null, { lasts }) : bounds;
  }
  if (start) return bounds;

  const inside = find(text, `(?:\\b(?:in|of|during)\\s+(${IN_MONTH})(?:\\s*(?:and|&)\\s*(${IN_MONTH}))?|\\bnext\\s+(week|month)${EDGE})`);
  if (!inside) return bounds;
  const [, name, lastName, unit] = inside;
  const first = name ? firstOfMonth(name, today) : /week/i.test(unit) ? nextSunday(today) : addDays(lastOfMonth(today), 1);
  return cutTo(inside, /week/i.test(unit ?? '') ? saturdayOf(first) : lastOfMonth(lastName ? firstOfMonth(lastName, first) : first), { start: first < today ? today : first });
}
