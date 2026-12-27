import { addDays, daysBetween, pad, weekdayOf } from '../../../shared/time';
import { buildItems, groupByDate, type CalendarData, type CalendarItem } from '../../lib/build-items';

export type Found = { kind: 'day'; date: string } | { kind: 'month'; month: string };

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const short = (names: string[]) => names.map((name, i) => [name.slice(0, 3), i] as const);
const MONTH = new Map([...MONTHS.map((name, i) => [name, i] as const), ...short(MONTHS), ['sept', 8]]);
const WEEKDAY = new Map([...WEEKDAYS.map((name, i) => [name, i] as const), ...short(WEEKDAYS), ['tues', 2], ['weds', 3], ['thur', 4], ['thurs', 4]]);
const FROM_TODAY = new Map([['today', 0], ['tonight', 0], ['tomorrow', 1], ['tmrw', 1], ['tmr', 1], ['yesterday', -1]]);

const FIRST_YEAR = 1970;
const LAST_YEAR = 2199;
const inRange = (year: number) => year >= FIRST_YEAR && year <= LAST_YEAR;

function real(year: number, month: number, day: number): string | null {
  if (!inRange(year)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = `${year}-${pad(month)}-${pad(day)}`;
  return addDays(date, 0) === date ? date : null;
}

function weekday(which: string | undefined, target: number, today: string): string {
  const now = weekdayOf(today);
  if (which === 'last') return addDays(today, -(((now - target + 6) % 7) + 1));
  if (which === 'next') return addDays(today, 7 - ((now + 6) % 7) + ((target + 6) % 7));
  return addDays(today, (target - now + 7) % 7);
}

export function findDay(query: string, today: string): Found | null {
  const text = query.toLowerCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ').trim();
  const [year, thisMonth] = today.split('-').map(Number);
  const day = (date: string | null): Found | null => (date ? { kind: 'day', date } : null);
  const monthDay = (month: number, dayOfMonth: number, given?: string) => {
    if (given) return day(real(given.length === 2 ? 2000 + Number(given) : Number(given), month, dayOfMonth));
    const years = [-4, -3, -2, -1, 0, 1, 2, 3, 4].flatMap((n) => real(year + n, month, dayOfMonth) ?? []);
    return day(years.sort((a, b) => Math.abs(daysBetween(today, a)) - Math.abs(daysBetween(today, b)))[0] ?? null);
  };
  const named = (name: string, dayOfMonth: string, given?: string) => {
    const month = MONTH.get(name);
    return month === undefined ? null : monthDay(month + 1, Number(dayOfMonth), given);
  };
  let m: RegExpExecArray | null;

  const offset = FROM_TODAY.get(text);
  if (offset !== undefined) return day(addDays(today, offset));
  if ((m = /^in (\d{1,3}) (day|week)s?$/.exec(text))) return day(addDays(today, Number(m[1]) * (m[2] === 'week' ? 7 : 1)));
  if ((m = /^(?:(this|next|last|on) )?([a-z]+)$/.exec(text)) && WEEKDAY.has(m[2])) return day(weekday(m[1], WEEKDAY.get(m[2])!, today));
  if ((m = /^(\d{4})-(\d\d?)-(\d\d?)$/.exec(text))) return day(real(Number(m[1]), Number(m[2]), Number(m[3])));
  if ((m = /^(\d\d?)\/(\d\d?)(?:\/(\d\d|\d{4}))?$/.exec(text))) return monthDay(Number(m[1]), Number(m[2]), m[3]);
  if ((m = /^([a-z]+) (\d\d?)(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(text))) return named(m[1], m[2], m[3]);
  if ((m = /^(\d\d?)(?:st|nd|rd|th)? ([a-z]+)(?: (\d{4}))?$/.exec(text))) return named(m[2], m[1], m[3]);
  if ((m = /^([a-z]+)(?: (\d{4}))?$/.exec(text)) && MONTH.has(m[1])) {
    const month = MONTH.get(m[1])! + 1;
    const away = (y: number) => Math.abs((y - year) * 12 + month - thisMonth);
    const nearest = [year - 1, year, year + 1].sort((a, b) => away(a) - away(b))[0];
    const given = Number(m[2] ?? nearest);
    return inRange(given) ? { kind: 'month', month: `${given}-${pad(month)}` } : null;
  }
  return null;
}

export function itemsOn(data: CalendarData, date: string, tz: string): CalendarItem[] {
  return groupByDate(buildItems(data, date, date, tz), date, date, tz).get(date) ?? [];
}
