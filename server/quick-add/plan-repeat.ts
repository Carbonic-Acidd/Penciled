import { UNCLEAR_MESSAGE, type QuickAddAddPlan, type QuickAddParse } from '../../shared/quick-add.js';
import { addDays, utcToZoned, weekdayOf } from '../../shared/time.js';
import { HttpError } from '../http.js';
import type { Snapshot } from './context.js';
import { learnDefaults } from './learned-defaults.js';
import { matchClass } from './match-class.js';
import { parseRule } from './parse-rule.js';
import { planAdd } from './plan-add.js';
import { lastDay } from './repeat-dates.js';
import { firstDay, namesNothing, readRepeat, refuseRepeat, type Repeat } from './repeat.js';
import { MONTH_DAY } from './span.js';

const PART_STARTS: Record<string, string> = { morning: '09:00', afternoon: '14:00', evening: '18:00', night: '20:00' };
const DUE_AT_NIGHT = { time: '23:00', durationMinutes: 59 };

export function refuseUnlessWeekly(said: string) {
  const refusal = refuseRepeat(said);
  if (refusal) throw new HttpError(422, refusal);
}

export function startsOn({ date, time, title }: QuickAddParse, weekdays: number[], snap: Snapshot): string {
  const { now, tz, today, past } = snap;
  const lastHour = utcToZoned(now, tz).time >= '23:00' ? '00:00' : null;
  if (date && date < today) return date;
  return firstDay(weekdays, date ?? today, time ?? learnDefaults(title, past, tz).time ?? lastHour, snap);
}

const BARE_RANGE = /(?<![\d:/-])(\d{1,2})(:\d\d)?\s*(?:-|–|to)\s*(\d{1,2})(:\d\d)?(?!\s*[ap]\.?m|[\w:/-])/i;

function spellOutRange(text: string): string {
  return text.replace(BARE_RANGE, (said, start: string, startMinute = '', end: string, endMinute = '') => {
    const [from, to] = [Number(start), Number(end)];
    if (from < 1 || from > 12 || to < 1 || to > 12) return said;
    const isMorning = from >= 7 && from < 12;
    const crossesNoon = to % 12 <= from % 12;
    return `${start}${startMinute}${isMorning ? 'am' : 'pm'}-${end}${endMinute}${isMorning === crossesNoon ? 'pm' : 'am'}`;
  });
}

function readRest({ rest, restOnDay, dayWord, partOfDay, show }: Repeat, { now, tz }: Snapshot): QuickAddParse {
  const read = (text: string) => parseRule(text, now, tz, { asAdd: true });
  const readings = [restOnDay, rest].map(read);
  const [onDay, alone] = readings.some((p) => p.time) ? readings : [restOnDay, rest].map((text) => read(spellOutRange(text)));
  const best = (onDay.time || partOfDay) && !onDay.title.toLowerCase().includes(dayWord) ? onDay : alone;
  const isEarly = partOfDay === 'morning' && best.time && best.time >= '13:00' && !/\d\s*p\.?m/i.test(rest);
  const time = isEarly && best.time ? `${String(Number(best.time.slice(0, 2)) - 12).padStart(2, '0')}${best.time.slice(2)}` : best.time;
  const title = show(best.intent === 'unclear' ? rest : best.title);
  return { ...best, intent: 'add', time, title: title[0].toUpperCase() + title.slice(1), location: best.location && show(best.location) };
}

export function timeOf(parsed: QuickAddParse, weekdays: number[], said: string, snap: Snapshot, partOfDay: string | null = null): Partial<QuickAddParse> {
  if (parsed.time || learnDefaults(parsed.title, snap.past, snap.tz).time) return {};
  if (partOfDay) return { time: PART_STARTS[partOfDay] };
  if (parsed.kind === 'event') return {};
  if (parsed.kind === 'assignment' || parsed.kind === 'project') return DUE_AT_NIGHT;
  const cls = snap.classes.find((c) => c.id === parsed.classId) ?? matchClass(said, snap.classes);
  const meeting = cls?.patterns.find((p) => (p.kind ?? 'meeting') === 'meeting' && weekdays.every((day) => p.weekdays.includes(day)));
  return meeting ? { time: meeting.start_time.slice(0, 5) } : {};
}

const LONGEST_REPEAT = 366;

export function planRepeat(said: string, snap: Snapshot, rulesOnly: boolean): QuickAddAddPlan | null {
  const repeat = readRepeat(said, { now: snap.now, tz: snap.tz, semesterEnd: snap.semester?.end_date ?? null });
  if (!repeat) return null;
  if ('refusal' in repeat) throw new HttpError(422, repeat.refusal);
  const { weekdays, lasts } = repeat;
  const rest = repeat.show(repeat.rest);
  if (namesNothing(rest)) throw new HttpError(422, UNCLEAR_MESSAGE, 'unclear');
  const read = readRest(repeat, snap);
  if (read.refusal) throw new HttpError(422, read.refusal);
  const parsed = { ...read, ...timeOf(read, weekdays, said, snap, repeat.partOfDay) };
  const saysDate = !weekdays.length || new RegExp(MONTH_DAY, 'iu').test(rest);
  const from = repeat.start ?? (saysDate ? parsed.date : null);
  const date = startsOn({ ...parsed, date: from }, weekdays, snap);
  const days = weekdays.length ? weekdays : [weekdayOf(date)];
  const until = lasts ? lastDay(date, lasts) : repeat.until;
  const latest = addDays(snap.today, LONGEST_REPEAT);
  return planAdd(rest, { ...parsed, date }, parsed, snap, rulesOnly, { weekdays: days, until: until && until > latest ? latest : until });
}
