import { addDays, dateRange, daysBetween, pad, utcToZoned, weekdayOf } from '../../shared/time.js';
import type { Snapshot } from './context.js';
import { dateReadings } from './parse-rule.js';
import { shortDay } from './plan-done.js';
import { readSpan } from './span.js';

export const DAY_MINUTES = 1440;
const HALF_DAY = DAY_MINUTES / 2;

export type AskedDays = { days: string[]; label: string };
export type AskedHours = { from: number; to: number; isMoment: boolean; label: string; takesEnd?: true };
export type AskedTime = { asked: AskedDays; hours: AskedHours | null };

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function dayName(date: string, today: string): string {
  const away = daysBetween(today, date);
  if (away === 0) return 'today';
  if (away === 1) return 'tomorrow';
  if (away === -1) return 'yesterday';
  if (away > 0 && away <= 6) return WEEKDAYS[weekdayOf(date)];
  const year = date.slice(0, 4) === today.slice(0, 4) ? '' : `, ${date.slice(0, 4)}`;
  return `${WEEKDAYS[weekdayOf(date)].slice(0, 3)}, ${shortDay(date)}${year}`;
}
const DATED = new RegExp(`^(?:${WEEKDAYS.map((d) => `${d}|${d.slice(0, 3)},`).join('|')})`);
export const onDay = (label: string) => (DATED.test(label) ? `on ${label}` : label);

const WEEKDAY = '(?:sun(?:day)?|mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)';
const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const ORDINAL = '\\d{1,2}(?:st|nd|rd|th)';
const DATE = `(?:${MONTH} (?:the )?(?:${ORDINAL}|\\d{1,2})(?! ?[ap]m)(?: \\d{4})?|(?:the )?${ORDINAL}(?: (?:of )?${MONTH})?(?: \\d{4})?|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?)`;
const DAY = `(?:(?:the )?day after tomorrow|today|tomorrow|yesterday|(?:(?:this|next|last) week (?:on )?)?(?:(?:this|next|last|coming) )*${WEEKDAY}(?: (?:this|next|last) week)?(?: (?:the )?${DATE})?|${DATE})`;
const PREPOSITION = '(?:(?:(?<!going )on|for|at|in|during|over|of|around) )*';
const COUNT = '(\\d{1,2}|an?|one|two|three|four|five|six|couple of)';
const HOUR = '(\\d{1,2})(?::(\\d\\d))? ?(?:([ap])m?)?(?![\\d:/]|st|nd|rd|th|[a-z])';
const NUMBER_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const count = (said: string) => (said.startsWith('couple') ? 2 : /^an?$/.test(said) ? 1 : NUMBER_WORDS.indexOf(said) > 0 ? NUMBER_WORDS.indexOf(said) : Number(said));

type Context = Pick<Snapshot, 'now' | 'tz' | 'today' | 'semester'> & { past: boolean };
type Taken = AskedDays & { rest: string };
const sundayOf = (date: string) => addDays(date, -weekdayOf(date));
const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();
const without = (text: string, m: RegExpMatchArray, put = '') => tidy(`${text.slice(0, m.index)} ${put} ${text.slice(m.index! + m[0].length)}`);

function oneDay(said: string, { now, tz, today, past }: Context): string | undefined {
  if (said.endsWith('day after tomorrow')) return addDays(today, 2);
  const readings = dateReadings(past ? `was ${said}` : said, now, tz);
  return readings.find((d) => (past ? d <= today : d >= today)) ?? readings[0];
}

function monthOf(year: number, month: number): string[] {
  const first = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
  return dateRange(first, new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10));
}

function takeMonth(text: string, { today, past }: Context): Taken | null {
  const [year, month] = [Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1];
  const relative = text.match(new RegExp(`${PREPOSITION}(?:(?:the )?rest of )?(this|next|last|the) month\\b`));
  if (relative) return { days: monthOf(year, month + ({ next: 1, last: -1 }[relative[1]] ?? 0)), label: `${relative[1].replace('the', 'this')} month`, rest: without(text, relative) };
  const named = text.match(new RegExp(`\\b(?:in|during|for|over) (${MONTH})(?: (\\d{4}))?(?! \\d)\\b`));
  if (!named) return null;
  const asked = MONTHS.findIndex((m) => m.toLowerCase().startsWith(named[1].slice(0, 3)));
  const askedYear = named[2] ? Number(named[2]) : year + (past ? (asked > month ? -1 : 0) : asked < month ? 1 : 0);
  return { days: monthOf(askedYear, asked), label: `in ${MONTHS[asked]}${askedYear === year ? '' : ` ${askedYear}`}`, rest: without(text, named) };
}

const DAYS_AFTER = 7;

function takeBound(text: string, context: Context): Taken | null {
  const end = `(?:the )?end of (?:the |this )?(week|month|semester|${MONTH})|(?:the |this )?(week|weekend|semester)|(next week|next weekend|${DAY})|(${MONTH})(?! \\d)`;
  const m = text.match(new RegExp(`(?<!(?:day|\\b(?:sun|mon|tue|wed|thu|fri|sat)|tomorrow|\\d|th|st|nd|rd|semester) )\\b(by|before|until|till|through|after) (?:${end})(?= |$)`));
  if (!m) return null;
  const { today, semester } = context;
  const saturday = addDays(sundayOf(today), 6);
  const [, side, endOf, during, day, monthName] = m;
  const isMonth = !!monthName || (!!endOf && !/^(?:week|month|semester)$/.test(endOf));
  if (isMonth) {
    if (side !== 'before' && !endOf) return null;
    const { days } = takeMonth(`in ${endOf ?? monthName}`, context)!;
    const last = endOf ? days[days.length - 1] : addDays(days[0], -1);
    const month = MONTHS[Number(days[0].slice(5, 7)) - 1];
    return side === 'after' || last < today ? null : { days: dateRange(today, last), label: `${side} ${endOf ? 'the end of ' : ''}${month}`, rest: without(text, m) };
  }
  const period = endOf ?? during;
  const named = day?.startsWith('next week') ? addDays(sundayOf(today), day === 'next week' ? 7 : 13) : day && oneDay(day, { ...context, past: false });
  const at = period === 'week' || period === 'weekend' ? (period === 'week' || side === 'before' ? saturday : addDays(saturday, 1))
    : period === 'month' ? monthOf(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1).at(-1)
    : period === 'semester' ? semester?.end_date : named;
  if (!at || at < today) return null;
  const rest = without(text, m);
  const what = period ? `${endOf ? 'the end of ' : ''}the ${period}` : day?.startsWith('next week') ? day : dayName(at, today);
  if (side === 'after') {
    if (period && period !== 'week' && period !== 'weekend') return null;
    const from = addDays(day === 'next week' ? addDays(at, 6) : at, 1);
    const to = addDays(from, DAYS_AFTER - 1);
    return { days: dateRange(from, to), label: `${shortDay(from)}–${from.slice(0, 7) === to.slice(0, 7) ? Number(to.slice(8)) : shortDay(to)}`, rest };
  }
  const last = side === 'before' ? addDays(at, -1) : at;
  return { days: dateRange(today, last < today ? today : last), label: `${side === 'till' ? 'until' : side} ${what}`, rest };
}

const NAMED_SPAN = /\b(this|next|last) (week|weekend)\b|\brest of (?:the|this) week\b/;

function takeSpan(text: string, { now, tz }: Context): Taken | null {
  const span = readSpan(text, now, tz);
  if (!span) return null;
  const { from, to } = span;
  const said = text.match(NAMED_SPAN)?.[0].replace(/^rest of this/, 'rest of the').replace(/^rest/, 'the rest') ?? (/\bweekend\b/.test(text) ? 'this weekend' : null);
  return { days: dateRange(from, to), label: said ?? `${shortDay(from)}–${from.slice(0, 7) === to.slice(0, 7) ? Number(to.slice(8)) : shortDay(to)}`, rest: span.rest };
}

function takeDays(text: string, context: Context): Taken | null {
  const { today, semester } = context;
  const term = text.match(new RegExp(`${PREPOSITION}(?:(?:the )?rest of )?(?:this|the) semester\\b(?! (?:end|start|begin|over))`));
  if (term && semester) return { days: dateRange(today, semester.end_date), label: 'this semester', rest: without(text, term) };
  const week = text.match(/\b(?:in|over|within) the next (?:week|7 days)\b/);
  if (week) return { days: dateRange(today, addDays(today, DAYS_AFTER)), label: 'in the next 7 days', rest: without(text, week) };
  const away = text.match(new RegExp(`\\bin (?:a )?${COUNT} (day|week)s?\\b|\\b(?:a|one) week (?:from|after) (${DAY})(?= |$)`));
  if (away) {
    const from = away[3] ? oneDay(away[3], context) : today;
    const day = from && addDays(from, away[3] ? 7 : count(away[1]) * (away[2] === 'week' ? 7 : 1));
    return day ? { days: [day], label: dayName(day, today), rest: without(text, away) } : null;
  }
  const found = takeMonth(text, context) ?? takeBound(text, context) ?? takeSpan(text, context);
  if (found) return found;
  const several = text.match(new RegExp(`${PREPOSITION}(${DAY}) (?:and|or|&) (?:on )?(${DAY})(?= |$)`)) ?? text.match(new RegExp(`${PREPOSITION}(${DAY})(?= |$)`));
  if (!several) return null;
  const days = [...new Set(several.slice(1).flatMap((said) => (said ? oneDay(said, context) ?? [] : [])))].sort();
  return days.length ? { days, label: days.map((d) => dayName(d, today)).join(' and '), rest: without(text, several) } : null;
}

type Clock = { minutes: number; isSure: boolean };

function readClock([hour, minute, half]: (string | undefined)[], isEvening: boolean): Clock | null {
  const h = Number(hour);
  const m = Number(minute ?? 0);
  if (h > 23 || m > 59) return null;
  if (half) return { minutes: (h % 12) * 60 + m + (half === 'p' ? HALF_DAY : 0), isSure: true };
  if (h === 0 || h > 12) return { minutes: h * 60 + m, isSure: true };
  if (h === 12) return { minutes: HALF_DAY + m, isSure: false };
  return { minutes: h * 60 + m + (h <= 7 || isEvening ? HALF_DAY : 0), isSure: false };
}

export function clockLabel(minutes: number): string {
  const at = minutes % DAY_MINUTES;
  if (at === 0) return 'midnight';
  if (at === HALF_DAY) return 'noon';
  const hour = Math.floor(at / 60) % 12 || 12;
  return `${hour}${at % 60 ? `:${pad(at % 60)}` : ''}${at < HALF_DAY ? 'am' : 'pm'}`;
}
export function clockRange(from: number, to: number): string {
  const [a, b] = [clockLabel(from), clockLabel(to)];
  return a.slice(-2) === b.slice(-2) && /\d/.test(a) && /\d/.test(b) ? `${a.slice(0, -2)}–${b}` : `${a}–${b}`;
}
export const minutesOf = (at: Date, tz: string) => {
  const { time } = utcToZoned(at, tz);
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
};

const PARTS: Record<string, [number, number]> = { morning: [0, HALF_DAY], afternoon: [HALF_DAY, 17 * 60], evening: [17 * 60, DAY_MINUTES], night: [18 * 60, DAY_MINUTES] };

export function between(from: number, end: number): AskedHours {
  const to = end > from ? end : end + HALF_DAY > from && end <= HALF_DAY ? end + HALF_DAY : DAY_MINUTES;
  return { from, to, isMoment: false, label: clockRange(from, to), takesEnd: true };
}
export const atMoment = (minutes: number): AskedHours => ({ from: minutes, to: minutes + 1, isMoment: true, label: `at ${clockLabel(minutes)}` });

type TakenHours = { hours: AskedHours; isSure: boolean; rest: string };

function takeHours(text: string, minutesNow: number): TakenHours | null {
  const now = text.match(/\b(?:right )?now\b/);
  if (now) return { hours: { ...atMoment(minutesNow), label: 'right now' }, isSure: true, rest: without(text, now, 'today') };
  const later = text.match(/\blater(?: on)?(?: today)?$|\b(?:the )?rest of (?:the day|today)\b/);
  if (later && !new RegExp(`\\b(?:or|${DAY})\\b`).test(without(text, later).replace(/\btoday\b/, ''))) return { hours: { from: minutesNow, to: DAY_MINUTES, isMoment: false, label: 'the rest of the day' }, isSure: true, rest: without(text, later, 'today') };
  const part = text.match(new RegExp(`(${DAY}|\\b(?:in the|this|at)) (morning|afternoon|evening|night)(?= |$)`));
  const partless = part ? without(text, part, /^(?:in the|this|at)$/.test(part[1]) ? '' : part[1]) : text;
  const isEvening = /evening|night/.test(part?.[2] ?? '');
  const range = partless.match(new RegExp(`(?:\\b(?:from|between) |(?<!\\b(?:hw|homework|quiz|lab|exam|pset|assignment|problem|chapter) ?|\\S))${HOUR} ?(?:and|to|-|–|until|till) ?${HOUR}`));
  if (range && (!/\band\b/.test(range[0]) || /^between/.test(range[0]))) {
    const [start, end] = [readClock(range.slice(1, 4), isEvening), readClock(range.slice(4, 7), isEvening)];
    if (!start || !end) return null;
    const near = [start.minutes % HALF_DAY, (start.minutes % HALF_DAY) + HALF_DAY].filter((minutes) => minutes < end.minutes).at(-1);
    return { hours: between(start.isSure || !end.isSure ? start.minutes : near ?? start.minutes, end.minutes), isSure: start.isSure, rest: without(partless, range) };
  }
  const one = partless.match(new RegExp(`(?:\\b(at|around|about|after|past|from|before|by|until|till) |@ ?)${HOUR}`)) ?? partless.match(/()(?<![\d/:])\b(\d{1,2})(?::(\d\d))? ?([ap])m?\b/) ?? partless.match(/()(?<![\d/])\b(\d{1,2}):(\d\d)()\b/);
  const clock = one && readClock([one[2], one[3], one[4]], isEvening);
  if (one && clock) {
    const at = clock.minutes;
    const label = clockLabel(at);
    const start = part ? PARTS[part[2]][0] : 0;
    const hours = /^(?:after|past|from)$/.test(one[1] ?? '') ? { from: at, to: DAY_MINUTES, isMoment: false, label: `after ${label}` }
      : one[1] === 'before' ? { from: start, to: at || DAY_MINUTES, isMoment: false, label: `before ${label}` }
      : /^(?:by|until|till)$/.test(one[1] ?? '') ? { from: start, to: at || DAY_MINUTES, isMoment: false, label: `${one[1] === 'by' ? 'by' : 'until'} ${label}`, takesEnd: true as const } : atMoment(at);
    return { hours, isSure: clock.isSure, rest: without(partless, one) };
  }
  if (!part) return null;
  const [from, to] = PARTS[part[2]];
  return { hours: { from, to, isMoment: false, label: part[2] }, isSure: true, rest: partless };
}

const withDigits = (text: string) => text
  .replace(new RegExp(`(?<=\\b(?:at|from|between|and|to|till|until|before|after|by|around) )(${NUMBER_WORDS.slice(1).join('|')})\\b`, 'g'), (word) => String(NUMBER_WORDS.indexOf(word)))
  .replace(/\bo ?clock\b/g, '').replace(/(?<=\b(?:at|from|between|and|to|till|until|before|after|by|around|day|tomorrow|today|-) )(noon|midday|midnight)\b/g, (word) => (word === 'midnight' ? '12am' : '12pm'));

export function timeLabel({ days, label }: AskedDays, hours: AskedHours | null, today: string): string {
  if (!hours) return label;
  if (/^(?:right now|the rest)/.test(hours.label)) return hours.label;
  if (days.length === 1 && days[0] === today && hours.label in PARTS) return hours.label === 'night' ? 'tonight' : `this ${hours.label}`;
  return `${label} ${hours.label}`;
}

export function readTime(said: string, context: Context): { time: AskedTime | null; rest: string } {
  const { now, tz, today, past } = context;
  const minutesNow = minutesOf(now, tz);
  const text = withDigits(tidy(said.replace(/\btil\b/g, 'till').replace(/\b(by|before|until|till|through) tonight\b/g, '$1 today').replace(/\btonight\b/g, 'today night').replace(/\bnxt\b/g, 'next').replace(/\b(?:wknd)\b/g, 'weekend').replace(/\bwk\b/g, 'week')
    .replace(/\b(?:my|the) (week|weekend|month)\b(?! (?:of|after)\b)/g, (all, period: string, at: number, whole: string) => (/\bend of $|rest of $/.test(whole.slice(0, at)) ? all : `this ${period}`))
    .replace(/\bmy day\b/g, 'today').replace(/\bnext (?:few|couple (?:of )?)days\b/g, 'next 3 days').replace(/\bbetween (?:now|today) and /g, 'from today to ').replace(/\b(?:from )?(?:right )?now (?=(?:till|until|to|through) )/g, 'today ').replace(/\ball day\b/g, '')));
  const taken = takeHours(text, minutesNow);
  const found = takeDays(taken?.rest ?? text, context);
  const rest = found?.rest ?? taken?.rest ?? text;
  if (!found && !taken) return { time: null, rest };
  const asked = found ? { days: found.days, label: found.label } : { days: [today], label: 'today' };
  if (!taken) return { time: { asked, hours: null }, rest };
  let { hours } = taken;
  if (/^(?:by|until|before|through) /.test(asked.label)) return { time: null, rest: said };
  if (asked.days.length === 1 && asked.days[0] === today && !past) {
    const isGone = () => (hours.isMoment ? hours.from : hours.to) < minutesNow || (hours.isMoment && hours.from === 0);
    const later = hours.from + HALF_DAY;
    if (!taken.isSure && hours.from > 0 && hours.from < minutesNow && hours.from < HALF_DAY) hours = hours.isMoment ? atMoment(later) : hours.to === DAY_MINUTES ? { ...hours, from: later, label: `after ${clockLabel(later)}` } : hours;
    if (isGone() && !found) return { time: { asked: { days: [addDays(today, 1)], label: 'tomorrow' }, hours: taken.hours }, rest };
  }
  return { time: { asked, hours }, rest };
}
