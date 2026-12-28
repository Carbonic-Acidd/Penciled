import { addDays, dateRange, daysBetween, pad, utcToZoned, weekdayOf } from '../../shared/time.js';
import { dateReadings, normalizeWords } from './parse-rule.js';
import { shortDay } from './plan-done.js';
import { readSpan } from './span.js';

export const DAY_MINUTES = 1440;
const HALF_DAY = DAY_MINUTES / 2;

export type AskedDays = { days: string[]; label: string; isSaid: boolean };
export type AskedHours = { from: number; to: number; isMoment: boolean; label: string };
export type AskedTime = { asked: AskedDays; hours: AskedHours | null };

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function dayName(date: string, today: string): string {
  const away = daysBetween(today, date);
  if (away === 0) return 'today';
  if (away === 1) return 'tomorrow';
  if (away === -1) return 'yesterday';
  return away > 0 && away <= 6 ? WEEKDAYS[weekdayOf(date)] : `${WEEKDAYS[weekdayOf(date)].slice(0, 3)}, ${shortDay(date)}`;
}
export const onDay = (label: string) => (/^[A-Z]/.test(label) && !/^(?:In|Next|This)\b/.test(label) ? `on ${label}` : label);

const RELATIVE_SPAN = /\b(this|next|last) (week|weekend|month)\b|\brest of (?:the|this) week\b/i;

function spanName(from: string, to: string, when: string): string {
  const said = when.match(RELATIVE_SPAN)?.[0].toLowerCase();
  if (said) return said.replace(/^rest/, 'the rest').replace(/of this/, 'of the');
  if (/\bweekend\b/i.test(when)) return 'this weekend';
  const end = from.slice(0, 7) === to.slice(0, 7) ? String(Number(to.slice(8))) : shortDay(to);
  return `${shortDay(from)}–${end}`;
}

function monthDays(when: string, today: string): string[] | null {
  const which = when.match(/\b(?:(this|next|last|the) )?(?:rest of (?:the |this )?)?month\b/i);
  if (!which) return null;
  const [year, month] = today.split('-').map(Number);
  const offset = { next: 1, last: -1 }[which[1]?.toLowerCase() ?? ''] ?? 0;
  const first = new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10);
  const end = new Date(Date.UTC(year, month + offset, 0)).toISOString().slice(0, 10);
  return dateRange(first, end);
}

const COUNTED = /\bnext (?:couple(?: of)?|few) days\b/i;
const THIS_WEEK = /^(?:(?:the|for|over|during|in)\s+)*(?:week|wk)$/i;

function readDays(when: string, now: Date, tz: string, past: boolean): { days: string[]; rest: string; named: string | null } | null {
  const today = utcToZoned(now, tz).date;
  const words = when.replace(/\bnxt\b/gi, 'next').replace(/\bwk\b/gi, 'week').replace(/\bwknd\b/gi, 'weekend').replace(COUNTED, 'next 3 days').replace(THIS_WEEK, 'this week').replace(/^(?:the )?weekend\b/i, 'this weekend');
  const month = monthDays(words, today);
  if (month) return { days: month, rest: '', named: spanName(month[0], month[month.length - 1], words) };
  const span = readSpan(words, now, tz);
  if (span) return { days: dateRange(span.from, span.to), rest: span.rest, named: spanName(span.from, span.to, words) };

  const oneDay = (text: string) => {
    const readings = dateReadings(past ? `was ${text}` : text, now, tz);
    return past ? readings.find((d) => d <= today) ?? readings[0] : readings.find((d) => d >= today) ?? readings[0];
  };
  const parts = words.split(/\s+(?:and|or|&)\s+/).filter((part) => NAMES_A_DAY.test(part));
  if (parts.length > 1) {
    const days = [...new Set(parts.flatMap((part) => oneDay(part) ?? []))].sort();
    if (days.length > 1) return { days, rest: '', named: days.map((d) => dayName(d, today)).join(' and ') };
  }
  if (!NAMES_A_DAY.test(words)) return null;
  const day = oneDay(words);
  return day ? { days: [day], rest: words, named: null } : null;
}

const MONTH = '(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
const DATE_WORDS = new RegExp(`\\b${MONTH} (?:the )?\\d{1,2}(?:st|nd|rd|th)?(?: \\d{4})?\\b|\\b(?:the )?\\d{1,2}(?:st|nd|rd|th)\\b(?: (?:of )?${MONTH})?|\\b\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?\\b`, 'gi');
const NAMES_A_DAY = new RegExp(`${DATE_WORDS.source}|\\b(?:today|tonight|tomorrow|yesterday|(?:sun|mon|tue|wed|thu|fri|sat)[a-z]*|week|weekend|month|days)\\b`, 'i');
const SPELLED: Record<string, string> = Object.fromEntries('one two three four five six seven eight nine ten eleven twelve'.split(' ').map((word, i) => [word, String(i + 1)]));
const CLOCK = '(\\d{1,2})(?::(\\d\\d))?\\s?([ap])?m?(?![\\d:])\\b';

type Clock = { minutes: number; isSure: boolean };

function readClock([hour, minute, half]: (string | undefined)[], isEvening: boolean): Clock | null {
  const h = Number(hour);
  const m = Number(minute ?? 0);
  if (h > 23 || m > 59) return null;
  if (half) return { minutes: (h % 12) * 60 + m + (half.toLowerCase() === 'p' ? HALF_DAY : 0), isSure: true };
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

const PARTS: Record<string, [number, number]> = { morning: [0, HALF_DAY], afternoon: [HALF_DAY, 17 * 60], evening: [17 * 60, DAY_MINUTES], night: [18 * 60, DAY_MINUTES] };

export function between(from: number, end: number): AskedHours {
  const to = end > from ? end : end + HALF_DAY > from && end <= HALF_DAY ? end + HALF_DAY : DAY_MINUTES;
  return { from, to, isMoment: false, label: clockRange(from, to) };
}
export const atMoment = (minutes: number): AskedHours => ({ from: minutes, to: minutes + 1, isMoment: true, label: `at ${clockLabel(minutes)}` });

function nearestBefore(start: number, end: number): number {
  const halves = [start % HALF_DAY, (start % HALF_DAY) + HALF_DAY].filter((minutes) => minutes < end);
  return halves.at(-1) ?? start;
}

function readHours(when: string): (AskedHours & { isSure: boolean }) | null {
  const text = when.replace(DATE_WORDS, ' ').toLowerCase().replace(/\b[a-z]+\b/g, (w) => SPELLED[w] ?? w).replace(/\bo ?clock\b/g, '').replace(/\b(?:noon|midday)\b/g, '12pm').replace(/\bmidnight\b/g, '12am').replace(/\s+/g, ' ');
  const isEvening = /\b(?:tonight|evening|night)\b/.test(text);
  const range = text.match(new RegExp(`(?<![\\d/])${CLOCK}\\s*(?:and|to|-|–|until|till|til|&)\\s*${CLOCK}`));
  if (range) {
    const end = readClock(range.slice(4, 7), isEvening);
    const start = readClock([range[1], range[2], range[3]], isEvening);
    if (start && end) {
      return { ...between(start.isSure || !end.isSure ? start.minutes : nearestBefore(start.minutes, end.minutes), end.minutes), isSure: start.isSure };
    }
  }
  const one = text.match(new RegExp(`(?:\\b(at|around|about|like|after|past|since|from|before|by|until|till)\\s+|@\\s*)${CLOCK}`)) ?? text.match(new RegExp(`()(?<![\\d/])(\\d{1,2})(?::(\\d\\d))?\\s?([ap])m?\\b`)) ?? text.match(/()(?<![\d/])(\d{1,2}):(\d\d)()/);
  const read = one && readClock([one[2], one[3], one[4]], isEvening);
  if (one && read) {
    if (/^(?:after|past|since|from)$/.test(one[1] ?? '')) return { from: read.minutes, to: DAY_MINUTES, isMoment: false, label: `after ${clockLabel(read.minutes)}`, isSure: read.isSure };
    if (/^(?:before|by|until|till)$/.test(one[1] ?? '')) return { from: 0, to: read.minutes || DAY_MINUTES, isMoment: false, label: `before ${clockLabel(read.minutes)}`, isSure: read.isSure };
    return { ...atMoment(read.minutes), isSure: read.isSure };
  }
  const part = /\btonight\b/.test(text) ? 'night' : text.match(/\b(morning|afternoon|evening|night)\b/)?.[1];
  if (!part) return null;
  const [from, to] = PARTS[part];
  return { from, to, isMoment: false, label: part, isSure: true };
}

const isPart = (label: string) => label in PARTS;

export function timeLabel({ days, label }: AskedDays, hours: AskedHours | null, today: string): string {
  if (!hours) return label;
  if (days.length === 1 && days[0] === today && isPart(hours.label)) return hours.label === 'night' ? 'tonight' : `this ${hours.label}`;
  return `${label} ${hours.label}`;
}

export function readTime(said: string, { now, tz, past = false }: { now: Date; tz: string; past?: boolean }): AskedTime | null {
  const when = normalizeWords(said);
  const { date: today, time } = utcToZoned(now, tz);
  const minutesNow = Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  const read = when.trim() ? readDays(when, now, tz, past) : null;
  if (/\bnow\b/i.test(when)) return { asked: { days: [today], label: 'right now', isSaid: true }, hours: { ...atMoment(minutesNow), label: '' } };
  const found = readHours(read ? read.rest : when);
  if (!read && !found && !/\blater\b/i.test(when)) return null;
  let days = read?.days ?? [today];
  const hours = found && { from: found.from, to: found.to, isMoment: found.isMoment, label: found.label };
  if (found && days.length === 1 && days[0] === today && !past) {
    const isGone = (found.isMoment ? found.from : found.to) <= minutesNow;
    if (isGone && !found.isSure && found.isMoment && found.from < HALF_DAY) return { asked: { days, label: 'today', isSaid: true }, hours: atMoment(found.from + HALF_DAY) };
    if (isGone && !read) days = [addDays(today, 1)];
  }
  return { asked: { days, label: read?.named ?? dayName(days[0], today), isSaid: !!read }, hours };
}
