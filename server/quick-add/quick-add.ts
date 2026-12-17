import { UNCLEAR_MESSAGE, type QuickAddDonePlan, type QuickAddParse, type QuickAddPlan, type QuickAddResult } from '../../shared/quick-add.js';
import { classOccurrences, eventOccurrences, type RecurringClass } from '../../shared/recurrence.js';
import { addDays, daysBetween, todayIn, utcToZoned, zonedToUtc } from '../../shared/time.js';
import { HttpError } from '../http.js';
import { getPushSender } from '../push/sender.js';
import type { Db } from '../supabase.js';
import { colorChoices, learnDefaults, normalizeTitle } from './learned-defaults.js';
import { parseRule } from './parse-rule.js';
import { parseQuickAdd } from './parser.js';

const GENERIC_WORDS = new Set(['intro', 'introduction', 'first', 'year', 'design', 'object', 'oriented', 'fundamentals', 'principles', 'class', 'course', 'section']);

/**
 * Find the class a sentence refers to: by course code ("CS 3500", "cs3500"), an abbreviation of two name words
 * in a row ("diff eq", "lin alg") or a distinctive name word ("Physics").
 */
export function matchClass<T extends { id: string; name: string }>(text: string, classes: T[]): T | undefined {
  const squashed = text.toLowerCase().replace(/\s+/g, '');
  const said: string[] = text.toLowerCase().match(/\p{L}+/gu) ?? [];
  const nameWords = (c: T) => c.name.toLowerCase().match(/\p{L}+/gu) ?? [];
  // Two words so one shared word ("Design club") never counts as an abbreviation.
  const abbreviates = (name: string[]) =>
    // A short second name word ("Introduction to") doesn't count, so "intro to programming" matches by "programming".
    said.some((w, i) => w.length >= 3 && said[i + 1]?.length >= 2 && name.some((n, j) => name[j + 1]?.length >= 3 && n.startsWith(w) && name[j + 1].startsWith(said[i + 1])));
  return (
    classes.find((c) => {
      const code = c.name.match(/^([A-Za-z]{2,5})\s*(\d{4})/);
      return code && squashed.includes(`${code[1]}${code[2]}`.toLowerCase());
    }) ??
    classes.find((c) => abbreviates(nameWords(c))) ??
    classes.find((c) => nameWords(c).some((w) => w.length >= 5 && !GENERIC_WORDS.has(w) && said.includes(w)))
  );
}

/**
 * Short line for the toast and push: "Lunch with Sam at Tatte 3–4pm", "Statics homework due Thu 11:59pm",
 * "Marked done: MATH 2331 Mon". The day is left out for today, a weekday within 6 days, else "Jan 13".
 */
export function summarize(
  item: { title: string; date: string; location?: string | null; due?: boolean; start?: Date; end?: Date | null },
  today: string,
  tz: string,
): string {
  const days = daysBetween(today, item.date);
  const noon = new Date(`${item.date}T12:00:00Z`);
  const day = days === 0 ? '' : noon.toLocaleDateString('en-US', days > 0 && days <= 6 ? { timeZone: 'UTC', weekday: 'short' } : { timeZone: 'UTC', month: 'short', day: 'numeric' });
  const t = (d: Date) => d.toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).replace(':00', '').replace(/\s/g, '').toLowerCase();
  let time = '';
  if (item.start) {
    const [a, b] = [t(item.start), item.end ? t(item.end) : ''];
    time = !b ? a : a.slice(-2) === b.slice(-2) ? `${a.slice(0, -2)}–${b}` : `${a}–${b}`;
  }
  return [item.title, item.location && `at ${item.location}`, item.due && 'due', day, time].filter(Boolean).join(' ');
}

type CurrentClass = RecurringClass & { name: string };

/**
 * Work out what one sentence would add or mark done for `userId`, without writing anything.
 * `rulesOnly` skips Gemini (the live preview runs on every pause in typing; free-tier quota is for real adds).
 * `db` may be a service client (token auth), so every query filters by user_id.
 */
export async function planQuickAdd(db: Db, userId: string, text: string, { now = new Date(), rulesOnly = false } = {}): Promise<QuickAddPlan> {
  const [{ data: profile }, { data: past }, { data: saved }, { data: allClasses }] = await Promise.all([
    db.from('profiles').select('timezone').eq('user_id', userId).single(),
    db.from('events').select('title, starts_at, duration_minutes, location, color').eq('user_id', userId).order('starts_at', { ascending: false }).limit(300),
    db.from('saved_colors').select('name, hex').eq('user_id', userId).order('created_at'),
    db.from('classes').select('id, name, start_date, end_date, class_patterns(kind, weekdays, start_time, end_time)').eq('user_id', userId),
  ]);
  const tz = profile?.timezone ?? 'America/New_York';
  const today = todayIn(tz, now);
  const classes: CurrentClass[] = (allClasses ?? []).filter((c) => c.end_date >= today).map(({ class_patterns, ...c }) => ({ ...c, patterns: class_patterns }));
  const parsed = rulesOnly
    ? parseRule(text, now, tz)
    : await parseQuickAdd(text, now, tz, colorChoices(saved ?? [], past ?? []), classes.map(({ id, name }) => ({ id, name })));
  if (parsed.intent === 'unclear') throw new HttpError(422, UNCLEAR_MESSAGE);
  const cls = classes.find((c) => c.id === parsed.classId) ?? matchClass(text, classes);
  if (parsed.intent === 'done') return planDone(db, userId, parsed, cls, tz, today, now);

  if (parsed.kind !== 'event' && cls) {
    const date = parsed.date ?? today;
    // Tests and quizzes with no time start when the class meets that day.
    const meeting = parsed.kind === 'exam' || parsed.kind === 'quiz' ? classOccurrences(cls, date, date, tz)[0] : undefined;
    const time = parsed.time ?? (meeting ? utcToZoned(meeting.startsAt, tz).time : parsed.kind === 'exam' ? '09:00' : '23:59');
    const due = zonedToUtc(date, time, tz);
    const meetingMinutes = meeting ? (meeting.endsAt.getTime() - meeting.startsAt.getTime()) / 60_000 : null;
    const duration = parsed.kind === 'exam' ? (parsed.durationMinutes ?? meetingMinutes) : null;
    const end = duration ? new Date(due.getTime() + duration * 60_000) : null;
    return {
      action: 'add', type: 'coursework', title: parsed.title, kind: parsed.kind, date, time, startsAt: due.toISOString(),
      durationMinutes: duration, location: null, color: null, class: { id: cls.id, name: cls.name }, filled: [],
      summary: summarize({ title: parsed.title, date, due: parsed.kind !== 'exam', start: due, end }, today, tz),
    };
  }

  const learned = learnDefaults(parsed.title, past ?? [], tz);
  const filled: string[] = [];
  const pick = <T>(given: T | null, guess: T | undefined, field: string, fallback: T): T => {
    if (given !== null) return given;
    if (guess !== undefined) {
      filled.push(field);
      return guess;
    }
    return fallback;
  };

  const nextHour = `${String((Number(utcToZoned(now, tz).time.slice(0, 2)) + 1) % 24).padStart(2, '0')}:00`;
  const date = parsed.date ?? today;
  const time = pick(parsed.time, learned.time, 'time', nextHour);
  const duration = pick(parsed.durationMinutes, learned.durationMinutes, 'duration', 60);
  const location = pick(parsed.location, learned.location, 'location', null);
  // An exact same-name match wins; otherwise Gemini's pick from saved colors and similar past events.
  const color = learned.color ?? parsed.color ?? null;
  if (color) filled.push('color');
  const start = zonedToUtc(date, time, tz);
  const end = new Date(start.getTime() + duration * 60_000);
  return {
    action: 'add', type: 'event', title: parsed.title, kind: 'event', date, time, startsAt: start.toISOString(),
    durationMinutes: duration, location, color, class: null, filled, summary: summarize({ title: parsed.title, date, location, start, end }, today, tz),
  };
}

const STOP_WORDS = new Set(['the', 'and', 'with', 'for', 'class', 'meeting']);
const titleWords = (s: string) => normalizeTitle(s).split(' ').filter((w) => (w.length >= 3 || /\d/.test(w)) && !STOP_WORDS.has(w));

/**
 * The one existing item a "done" sentence means: the class's coursework of that kind, the class meeting that day,
 * or an event sharing a title word (on the date said, else the next 7 days). Most shared title words wins, then open
 * over done, then the occurrence nearest to now.
 */
async function planDone(db: Db, userId: string, parsed: QuickAddParse, cls: CurrentClass | undefined, tz: string, today: string, now: Date): Promise<QuickAddDonePlan> {
  type Candidate = Omit<QuickAddDonePlan, 'action' | 'summary'> & { done: boolean; score: number };
  const said = titleWords(parsed.title);
  const overlap = (title: string) => titleWords(title).filter((w) => said.includes(w)).length;
  const found: Candidate[] = [];

  if (cls && parsed.kind !== 'event') {
    const { data, error } = await db.from('coursework').select('id, title, due_at, is_completed').eq('user_id', userId).eq('class_id', cls.id).eq('kind', parsed.kind);
    if (error) throw error;
    for (const c of data) {
      const due = new Date(c.due_at);
      const date = utcToZoned(due, tz).date;
      // The day only ranks: Gemini sometimes fills in today for "finished my statics homework".
      found.push({ type: 'coursework', id: c.id, title: c.title, date, startsAt: due.toISOString(), perOccurrence: false, done: c.is_completed, score: overlap(c.title) + (date === parsed.date ? 0.5 : 0) });
    }
  } else {
    const from = parsed.date ?? today;
    const to = parsed.date ?? addDays(today, 7);
    const { data: completions, error } = await db.from('occurrence_completions').select('class_id, event_id, occurrence_date').eq('user_id', userId).gte('occurrence_date', from).lte('occurrence_date', to);
    if (error) throw error;
    const isDone = (id: string, date: string) => completions.some((x) => (x.class_id ?? x.event_id) === id && x.occurrence_date === date);

    const meeting = () => {
      const o = cls && classOccurrences(cls, from, from, tz)[0];
      if (cls && o) found.push({ type: 'class', id: cls.id, title: cls.name, date: from, startsAt: o.startsAt.toISOString(), perOccurrence: true, done: isDone(cls.id, from), score: 0 });
    };
    // "Diff eq class canceled" is the class; "Physics club canceled" tries same-named events before the Physics class.
    if (cls && /\b(class|lecture|lab|recitation)\b/i.test(parsed.title)) meeting();
    else {
      const windowStart = zonedToUtc(addDays(from, -3), '00:00', tz).toISOString();
      const { data: events, error: eventsError } = await db
        .from('events')
        .select('id, title, starts_at, duration_minutes, repeat, weekdays, repeat_until, is_completed')
        .eq('user_id', userId)
        .lt('starts_at', zonedToUtc(addDays(to, 1), '00:00', tz).toISOString())
        .or(`repeat.eq.weekly,starts_at.gte."${windowStart}"`);
      if (eventsError) throw eventsError;
      for (const e of events) {
        const score = overlap(e.title);
        if (!score) continue;
        const weekly = e.repeat === 'weekly';
        for (const o of eventOccurrences(e, from, to, tz)) {
          found.push({ type: 'event', id: e.id, title: e.title, date: o.date, startsAt: o.startsAt.toISOString(), perOccurrence: weekly, done: weekly ? isDone(e.id, o.date) : e.is_completed, score });
        }
      }
      if (!found.length) meeting();
    }
  }

  const distance = (c: Candidate) => Math.abs(Date.parse(c.startsAt) - now.getTime());
  found.sort((a, b) => b.score - a.score || Number(a.done) - Number(b.done) || distance(a) - distance(b));
  const pick = found[0];
  if (!pick) throw new HttpError(422, `Couldn’t find ${parsed.title} to mark done.`);
  if (pick.done) throw new HttpError(409, `${pick.title} is already done.`);
  const { type, id, title, date, startsAt, perOccurrence } = pick;
  // Non-breaking space so a phone toast never splits "CS 3500".
  const label = type === 'class' ? (title.match(/^[A-Za-z]{2,5}\s*\d{4}/)?.[0].replace(/\s+/, ' ') ?? title) : title;
  return { action: 'done', type, id, title, date, startsAt, perOccurrence, summary: summarize({ title: `Marked done: ${label}`, date }, today, tz) };
}

/**
 * Carry out one sentence for `userId` immediately (quick adds skip review): add the item, or mark the matched one done.
 * `push` sends the confirmation notification; the in-app bar turns it off since it shows a toast.
 */
export async function quickAdd(db: Db, userId: string, text: string, { now = new Date(), push = true } = {}): Promise<QuickAddResult> {
  const plan = await planQuickAdd(db, userId, text, { now });
  const { title, date, summary } = plan;

  if (plan.action === 'done') {
    const { type, id, startsAt, perOccurrence } = plan;
    // Explicit user_id: a service client (token request) has no auth.uid() for the column default.
    const { error } = perOccurrence
      ? await db.from('occurrence_completions').insert({ user_id: userId, occurrence_date: date, ...(type === 'class' ? { class_id: id } : { event_id: id }) })
      : await db.from(type === 'event' ? 'events' : 'coursework').update({ is_completed: true, completed_at: now.toISOString() }).eq('id', id).eq('user_id', userId);
    if (error) throw error;
    const open = type === 'class' ? `class:${id}:${startsAt}` : type === 'event' ? `event:${id}:${date}` : `coursework:${id}`;
    return finish(userId, push, { action: 'done', type, id, title, date, summary, filled: [], perOccurrence, url: `/?view=day&date=${date}&open=${open}` });
  }

  const { type, filled } = plan;
  if (type === 'coursework') {
    const { data, error } = await db
      .from('coursework')
      .insert({
        user_id: userId, class_id: plan.class!.id, kind: plan.kind, title, due_at: plan.startsAt,
        duration_minutes: plan.durationMinutes, source: 'quick_add',
      })
      .select('id')
      .single();
    if (error) throw error;
    return finish(userId, push, { action: 'add', type, id: data.id, title, date, summary, filled, perOccurrence: false, url: `/?view=day&date=${date}&open=coursework:${data.id}` });
  }

  const { data, error } = await db
    .from('events')
    .insert({
      user_id: userId, title, starts_at: plan.startsAt, duration_minutes: plan.durationMinutes!,
      location: plan.location, color: plan.color, source: 'quick_add',
    })
    .select('id')
    .single();
  if (error) throw error;
  return finish(userId, push, { action: 'add', type, id: data.id, title, date, summary, filled, perOccurrence: false, url: `/?view=day&date=${date}&open=event:${data.id}:${date}` });
}

async function finish(userId: string, push: boolean, result: QuickAddResult): Promise<QuickAddResult> {
  if (push) await getPushSender().send(userId, { title: result.summary, body: '', url: result.url });
  return result;
}
