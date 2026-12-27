import { eventOccurrences, shownDate, weeklyIn } from '../../shared/recurrence.js';
import { addDays, dateRange, todayIn, utcToZoned, weekdayOf, wholeDays } from '../../shared/time.js';
import type { Db } from '../supabase.js';
import type { learnDefaults } from './learned-defaults.js';
import { spanLabel, type CurrentClass, type DoneCompletion, type DoneCoursework, type DoneEvent } from './plan-done.js';

export type SnapClass = CurrentClass & { ref: string; color: string | null };
export type SnapWork = DoneCoursework & { ref: string; progress: number | null; source: string; is_edited: boolean };
export type SnapEvent = DoneEvent & { ref: string; location: string | null; color: string | null; source: string; is_edited: boolean };
export type SnapCompletion = DoneCompletion & { id: string; occurrence_time: string | null };
export type PastEvent = Parameters<typeof learnDefaults>[1][number];

export type Snapshot = {
  tz: string;
  today: string;
  now: Date;
  semester: { start_date: string; end_date: string } | null;
  classes: SnapClass[];
  allClasses: SnapClass[];
  coursework: SnapWork[];
  events: SnapEvent[];
  completions: SnapCompletion[];
  saved: { name: string; hex: string }[];
  past: PastEvent[];
};

export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_BACK = 14;
const DAYS_AHEAD = 42;

export async function loadSnapshot(db: Db, userId: string, now: Date): Promise<Snapshot> {
  const around = (days: number) => new Date(now.getTime() + days * 86_400_000).toISOString();
  const aroundDay = (days: number) => around(days).slice(0, 10);
  const results = await Promise.all([
    db.from('profiles').select('timezone').eq('user_id', userId).single(),
    db.from('semesters').select('start_date, end_date').eq('user_id', userId).eq('is_archived', false).order('start_date'),
    db.from('classes').select('id, name, color, start_date, end_date, class_patterns(kind, weekdays, start_time, end_time)').eq('user_id', userId).order('name'),
    db.from('coursework').select('id, title, kind, class_id, due_at, duration_minutes, is_completed, progress, source, is_edited').eq('user_id', userId)
      .gte('due_at', around(-181)).lt('due_at', around(366)).order('due_at'),
    db.from('events').select('id, title, starts_at, duration_minutes, repeat, weekdays, repeat_until, timezone, is_completed, location, color, source, is_edited').eq('user_id', userId)
      .or(`repeat.eq.weekly,and(starts_at.gte."${around(-181)}",starts_at.lt."${around(366)}")`).order('starts_at'),
    db.from('occurrence_completions').select('id, class_id, event_id, occurrence_date, occurrence_time').eq('user_id', userId)
      .gte('occurrence_date', aroundDay(-61)).lte('occurrence_date', aroundDay(121)),
    db.from('saved_colors').select('name, hex').eq('user_id', userId).order('created_at'),
    db.from('events').select('title, starts_at, duration_minutes, location, color').eq('user_id', userId).order('starts_at', { ascending: false }).limit(300),
  ]);
  for (const { error } of results) if (error) throw error;
  const [profile, semesters, classRows, coursework, events, completions, saved, past] = results;
  const tz = profile.data?.timezone ?? 'America/New_York';
  const today = todayIn(tz, now);
  const current = (c: { end_date: string }) => c.end_date >= today;
  const allClasses: SnapClass[] = [...(classRows.data ?? [])]
    .sort((a, b) => Number(current(b)) - Number(current(a)))
    .map(({ class_patterns, ...c }, i) => ({ ...c, ref: `c${i + 1}`, patterns: class_patterns }));
  const eventOf = new Map((events.data ?? []).map((e) => [e.id, e]));
  const semester = (semesters.data ?? []).find((s) => s.end_date >= today) ?? null;
  return {
    tz,
    today,
    now,
    semester,
    classes: allClasses.filter(current),
    allClasses,
    coursework: (coursework.data ?? []).map((c, i) => ({ ...c, ref: `w${i + 1}` })),
    events: (events.data ?? []).map((e, i) => ({ ...e, ref: `e${i + 1}` })),
    completions: (completions.data ?? []).map((x) => {
      const event = eventOf.get(x.event_id ?? '');
      return event ? { ...x, occurrence_date: shownDate(event, x.occurrence_date, tz) } : x;
    }),
    saved: saved.data ?? [],
    past: past.data ?? [],
  };
}

export function inView(snap: Snapshot) {
  const { tz, today } = snap;
  const from = addDays(today, -DAYS_BACK);
  const to = addDays(today, DAYS_AHEAD);
  const inWindow = (date: string) => date >= from && date <= to;
  const classes = snap.allClasses.filter((c) => c.end_date >= from);
  const coursework = snap.coursework.filter(
    (c) => inWindow(utcToZoned(new Date(c.due_at), tz).date) || (c.kind === 'project' && !c.is_completed),
  );
  const events = snap.events.filter((e) =>
    e.repeat === 'weekly' ? !e.repeat_until || e.repeat_until >= from : eventOccurrences(e, from, to, tz).length > 0,
  );
  const refs = new Map([...classes, ...events].map((x) => [x.id, x.ref]));
  const completions = snap.completions
    .flatMap((x) => {
      const ref = refs.get(x.class_id ?? x.event_id ?? '');
      return ref && inWindow(x.occurrence_date) ? [{ ref, date: x.occurrence_date, time: x.occurrence_time?.slice(0, 5) ?? null }] : [];
    })
    .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  return { classes, coursework, events, completions };
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 80);
const dayName = (date: string) => DAYS[weekdayOf(date)];
const weekdayList = (days: number[]) => [...days].sort((a, b) => a - b).map((d) => DAYS[d]).join(' ');

function dateTable(today: string): string[] {
  const sunday = (date: string) => addDays(date, -weekdayOf(date));
  const thisWeek = sunday(today);
  const lines: string[] = [];
  for (let start = sunday(addDays(today, -DAYS_BACK)); start <= addDays(today, DAYS_AHEAD); start = addDays(start, 7)) {
    const end = addDays(start, 6);
    const tag = start === thisWeek ? ' (this week)' : start === addDays(thisWeek, 7) ? ' (next week)' : '';
    lines.push(`Week ${spanLabel({ from: start, to: end })}${tag}: ${dateRange(start, end).map((d) => `${dayName(d)} ${d}`).join(', ')}`);
  }
  return lines;
}

const section = (name: string, lines: string[]) => (lines.length ? [`${name}:`, ...lines] : [`${name}: none`]);

export function renderSnapshot(snap: Snapshot): string {
  const { tz, today, now, semester, saved } = snap;
  const view = inView(snap);
  const local = (iso: string) => {
    const { date, time } = utcToZoned(new Date(iso), tz);
    return `${dayName(date)} ${date} ${time}`;
  };
  const classRef = new Map(snap.allClasses.map((c) => [c.id, c.ref]));

  const classes = view.classes.map((c) => {
    const meetings = c.patterns
      .filter((p) => (p.kind ?? 'meeting') === 'meeting')
      .map((p) => `${weekdayList(p.weekdays)} ${p.start_time.slice(0, 5)}–${p.end_time.slice(0, 5)}`)
      .join('; ');
    const starts = c.start_date > today ? `from ${c.start_date} ` : '';
    return `${c.ref} ${oneLine(c.name)}: ${meetings || 'no meeting times'} (${starts}until ${c.end_date})`;
  });
  const coursework = view.coursework.map((c) => {
    const cls = classRef.get(c.class_id);
    const progress = c.kind === 'project' && c.progress !== null ? `, progress ${c.progress}%` : '';
    return `${c.ref} [${c.kind}] ${oneLine(c.title)}${cls ? ` (${cls})` : ''} due ${local(c.due_at)}, ${c.is_completed ? 'done' : 'open'}${progress}`;
  });
  const events = view.events.map((e) => {
    const place = e.location ? ` at ${oneLine(e.location)}` : '';
    const start = new Date(e.starts_at);
    const days = wholeDays(start, new Date(start.getTime() + e.duration_minutes * 60_000), tz);
    if (days && e.repeat !== 'weekly') return `${e.ref} ${oneLine(e.title)} ${days.from}${days.to > days.from ? ` to ${days.to}` : ''} all day${place}${e.is_completed ? ', done' : ''}`;
    if (e.repeat !== 'weekly') return `${e.ref} ${oneLine(e.title)} ${local(e.starts_at)} ${e.duration_minutes}min${place}${e.is_completed ? ', done' : ''}`;
    const first = utcToZoned(new Date(e.starts_at), tz);
    const starts = first.date > today ? ` from ${first.date}` : '';
    const next = eventOccurrences(e, today, addDays(today, 7), tz)[0]?.startsAt ?? new Date(e.starts_at);
    const repeats = weeklyIn(e, tz, next);
    const until = repeats.until ? ` until ${repeats.until}` : '';
    return `${e.ref} ${oneLine(e.title)} weekly ${weekdayList(repeats.weekdays)} ${days ? 'all day' : `${utcToZoned(next, tz).time} ${e.duration_minutes}min`}${starts}${until}${place}`;
  });

  return [
    `Today: ${dayName(today)} ${today} ${utcToZoned(now, tz).time}, timezone ${tz}. Weeks start Sunday. Semester: ${semester ? `${semester.start_date} to ${semester.end_date}` : 'none'}.`,
    ...dateTable(today),
    ...section('Classes', classes),
    ...section('Coursework', coursework),
    ...section('Events', events),
    ...view.completions.map((x) => `done: ${x.ref} ${x.date}${x.time ? ` ${x.time}` : ''}`),
    `Saved colors: ${saved.map((c) => oneLine(c.name)).join(', ') || 'none'}`,
  ].join('\n');
}
