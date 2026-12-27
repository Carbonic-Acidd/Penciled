import { MAX_SPAN_DAYS, UNCLEAR_MESSAGE, type QuickAddAddPlan, type QuickAddParse } from '../../shared/quick-add.js';
import { snapToMeeting } from '../../shared/replace-class.js';
import { addDays, dateRange, daysBetween, utcToZoned, weekdayOf, wholeDayTimes, zonedToUtc, type DaySpan } from '../../shared/time.js';
import { geminiEnabled } from '../gemini.js';
import { HttpError } from '../http.js';
import { DAYS, type Snapshot } from './context.js';
import { learnDefaults, matchSavedColor } from './learned-defaults.js';
import { matchClass } from './match-class.js';
import { shortDay } from './plan-done.js';
import { splitLocation } from './title-location.js';

export function summarize(
  item: { title: string; date: string; location?: string | null; due?: boolean; start?: Date; end?: Date | null },
  today: string,
  tz: string,
): string {
  const days = daysBetween(today, item.date);
  const noon = new Date(`${item.date}T12:00:00Z`);
  const day = days === 0 ? '' : days > 0 && days <= 6 ? noon.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short' }) : shortDay(item.date);
  const t = (d: Date) => d.toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).replace(':00', '').replace(/\s/g, '').toLowerCase();
  let time = '';
  if (item.start) {
    const [a, b] = [t(item.start), item.end ? t(item.end) : ''];
    time = !b ? a : a.slice(-2) === b.slice(-2) ? `${a.slice(0, -2)}–${b}` : `${a}–${b}`;
  }
  return [item.title, item.location && `at ${item.location}`, item.due && 'due', day, time].filter(Boolean).join(' ');
}

export function daysLabel({ from, to }: DaySpan, today: string): string {
  const isNear = (date: string) => date >= today && daysBetween(today, date) <= 6;
  if (from === to && from === today) return 'today';
  const near = isNear(from) && isNear(to);
  const name = (date: string) => (near ? DAYS[weekdayOf(date)] : shortDay(date));
  if (from === to) return name(from);
  return `${name(from)}–${!near && from.slice(0, 7) === to.slice(0, 7) ? Number(to.slice(8)) : name(to)}`;
}

const REPEAT_DAYS = 120;

function weekly(repeat: { weekdays: number[]; until: string | null }, start: string, snap: Snapshot) {
  const weekdays = [...new Set(repeat.weekdays)].sort((a, b) => a - b);
  const date = dateRange(start, addDays(start, 6)).find((d) => weekdays.includes(weekdayOf(d))) ?? start;
  const semesterEnd = snap.semester?.end_date;
  const until = repeat.until ?? (semesterEnd && semesterEnd >= date ? semesterEnd : addDays(snap.today, REPEAT_DAYS));
  if (until < date) throw new HttpError(422, 'That repeat ends before it starts, so nothing was added.');
  return { date, repeat: { weekdays, until } };
}

export function planAdd(
  text: string, parsed: QuickAddParse, rule: QuickAddParse, snap: Snapshot, rulesOnly: boolean,
  repeat?: { weekdays: number[]; until: string | null } | null,
): QuickAddAddPlan {
  const { tz, today, now, past, saved, classes } = snap;
  const cls = classes.find((c) => c.id === parsed.classId) ?? matchClass(text, classes);

  if (!repeat && parsed.kind !== 'event' && cls) {
    const date = parsed.date ?? today;
    const given = zonedToUtc(date, parsed.time ?? (parsed.kind === 'exam' ? '09:00' : '23:59'), tz);
    const length = parsed.kind === 'exam' ? parsed.durationMinutes : null;
    const slot = snapToMeeting({ kind: parsed.kind, due_at: given.toISOString(), duration_minutes: length }, cls, tz, parsed.time != null);
    const due = slot ? new Date(slot.due_at) : given;
    const time = utcToZoned(due, tz).time;
    const duration = slot ? slot.duration_minutes : length;
    const end = slot ? slot.meeting.endsAt : duration ? new Date(due.getTime() + duration * 60_000) : null;
    return {
      action: 'add', type: 'coursework', title: parsed.title, kind: parsed.kind, date, time, startsAt: due.toISOString(),
      durationMinutes: duration, location: null, color: null, class: { id: cls.id, name: cls.name }, filled: [],
      summary: summarize({ title: parsed.title, date, due: parsed.kind !== 'exam' && !slot, start: due, end }, today, tz),
    };
  }

  const split = splitLocation(parsed.title, parsed.location) ?? (parsed.location ? null : splitLocation(parsed.title, rule.location, { atOnly: true }));
  if (split) parsed = { ...parsed, title: split.title, location: parsed.location ?? split.location };
  const learned = learnDefaults(parsed.title, past, tz);
  const rulesRead = rulesOnly || !geminiEnabled();
  if (!repeat && rulesRead && !parsed.date && !parsed.time && !parsed.location && !parsed.durationMinutes && !Object.keys(learned).length) {
    throw new HttpError(422, UNCLEAR_MESSAGE, 'unclear');
  }
  const filled: string[] = [];
  const pick = <T>(given: T | null, guess: T | undefined, field: string, fallback: T): T => {
    if (given !== null) return given;
    if (guess !== undefined) {
      filled.push(field);
      return guess;
    }
    return fallback;
  };

  const hour = Number(utcToZoned(now, tz).time.slice(0, 2)) + 1;
  const nextHour = `${String(hour % 24).padStart(2, '0')}:00`;
  const from = parsed.date ?? today;
  const days = { from, to: !repeat && parsed.until && parsed.until > from ? parsed.until : from };
  const eachDay = !repeat && !parsed.allDay && days.to > from ? { weekdays: dateRange(from, addDays(from, 6)).filter((d) => d <= days.to).map(weekdayOf), until: days.to } : null;
  const series = repeat || eachDay ? weekly((repeat ?? eachDay)!, from, snap) : null;
  const time = pick(parsed.time, learned.time, 'time', nextHour);
  const day = series?.date ?? parsed.date ?? today;
  const date = !series && hour === 24 && parsed.time === null && time === nextHour && day === today ? addDays(today, 1) : day;
  const duration = pick(parsed.durationMinutes, learned.durationMinutes, 'duration', 60);
  if (parsed.allDay) filled.length = 0;
  const location = pick(parsed.location, learned.location, 'location', null);
  const title = splitLocation(parsed.title, location)?.title ?? parsed.title;
  const color = learned.color ?? (parsed.color !== undefined ? parsed.color : matchSavedColor(title, saved)) ?? null;
  if (color) filled.push('color');
  if (parsed.allDay) {
    if (daysBetween(days.from, days.to) >= MAX_SPAN_DAYS) throw new HttpError(422, `That’s more than ${MAX_SPAN_DAYS} days, so nothing was added.`);
    const span = series ? { from: date, to: date } : days;
    const { startsAt, minutes } = wholeDayTimes(span, tz);
    const when = series ? `${series.repeat.weekdays.map((d) => DAYS[d]).join(', ')}, all day until ${shortDay(series.repeat.until)}` : `${daysLabel(span, today)}, all day`;
    return {
      action: 'add', type: 'event', title, kind: 'event', date: span.from, time: '00:00', startsAt: startsAt.toISOString(),
      durationMinutes: minutes, location, color, class: null, filled, ...(series ? { repeat: series.repeat } : {}),
      summary: [title, location && `at ${location}`, when].filter(Boolean).join(' '),
    };
  }
  const start = zonedToUtc(date, time, tz);
  const end = new Date(start.getTime() + duration * 60_000);
  const named = [title, location && `at ${location}`].filter(Boolean).join(' ');
  const summary = eachDay
    ? summarize({ title: `${named} ${daysLabel(days, today)}`, date: today, start, end }, today, tz)
    : series
    ? `${summarize({ title: `${named} ${series.repeat.weekdays.map((d) => DAYS[d]).join(', ')}`, date: today, start, end }, today, tz)} until ${shortDay(series.repeat.until)}`
    : summarize({ title, date, location, start, end }, today, tz);
  return {
    action: 'add', type: 'event', title, kind: 'event', date, time, startsAt: start.toISOString(),
    durationMinutes: duration, location, color, class: null, filled, ...(series ? { repeat: series.repeat } : {}), summary,
  };
}
