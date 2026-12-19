import { TEST_SUMMARY, UNCLEAR_MESSAGE, type QuickAddDonePlan, type QuickAddParse, type QuickAddPlan, type QuickAddResult, type QuickAddTestResult } from '../../shared/quick-add.js';
import { snapToMeeting } from '../../shared/replace-class.js';
import { daysBetween, todayIn, utcToZoned, zonedToUtc } from '../../shared/time.js';
import { geminiEnabled } from '../gemini.js';
import { HttpError } from '../http.js';
import { getPushSender } from '../push/sender.js';
import type { Db } from '../supabase.js';
import { colorChoices, learnDefaults, matchSavedColor } from './learned-defaults.js';
import { matchClass } from './match-class.js';
import { parseRule, doneFallback } from './parse-rule.js';
import { parseQuickAdd } from './parser.js';
import { findDone, prepareDone, shortName, type CurrentClass } from './plan-done.js';
import { splitLocation } from './title-location.js';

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
  const everyClass: CurrentClass[] = (allClasses ?? []).map(({ class_patterns, ...c }) => ({ ...c, patterns: class_patterns }));
  const classes = everyClass.filter((c) => c.end_date >= today);
  let parsed = rulesOnly
    ? parseRule(text, now, tz)
    : await parseQuickAdd(text, now, tz, colorChoices(saved ?? [], past ?? []), classes.map(({ id, name }) => ({ id, name })));
  const rule = rulesOnly ? parsed : parseRule(text, now, tz);
  // Gemini never gets the last word on "unclear" for a sentence that says done and names a class ("cancle my statcs calss").
  if (parsed.intent === 'unclear' && rule.intent === 'done' && matchClass(text, classes)) parsed = rule;
  if (parsed.intent === 'unclear') throw new HttpError(422, UNCLEAR_MESSAGE);
  if (parsed.intent === 'done') {
    try {
      return await planDone(db, userId, text, parsed, rule, everyClass, tz, today, now);
    } catch (e) {
      // A weak cue that matched nothing ("Skip day party saturday") is an add.
      const asAdd = e instanceof HttpError && e.status === 422 && e.message.startsWith('Couldn’t find') ? doneFallback(text, now, tz) : null;
      if (!asAdd) throw e;
      parsed = asAdd;
    }
  }
  const cls = classes.find((c) => c.id === parsed.classId) ?? matchClass(text, classes);

  if (parsed.kind !== 'event' && cls) {
    const date = parsed.date ?? today;
    const given = zonedToUtc(date, parsed.time ?? (parsed.kind === 'exam' ? '09:00' : '23:59'), tz);
    const length = parsed.kind === 'exam' ? parsed.durationMinutes : null;
    // An exam or quiz on a day the class meets takes that meeting's slot, whatever length was said; a stated time
    // outside class (an evening midterm) stays.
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

  // The place goes in location only, never also in the title (Gemini sometimes returns "Party at Nathan's house" with
  // location "Nathan's house", or with no location at all when the rule parser found one after "at").
  const split = splitLocation(parsed.title, parsed.location) ?? (parsed.location ? null : splitLocation(parsed.title, rule.location, { atOnly: true }));
  if (split) parsed = { ...parsed, title: split.title, location: parsed.location ?? split.location };
  const learned = learnDefaults(parsed.title, past ?? [], tz);
  // The rule parser can't tell gibberish ("blorp zing") from a name: with no day, time or past event to go on, add nothing
  // (the same rule as when Gemini is down).
  const rulesRead = rulesOnly || !geminiEnabled();
  if (rulesRead && !parsed.date && !parsed.time && !parsed.location && !parsed.durationMinutes && !Object.keys(learned).length) {
    throw new HttpError(422, UNCLEAR_MESSAGE);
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

  const nextHour = `${String((Number(utcToZoned(now, tz).time.slice(0, 2)) + 1) % 24).padStart(2, '0')}:00`;
  const date = parsed.date ?? today;
  const time = pick(parsed.time, learned.time, 'time', nextHour);
  const duration = pick(parsed.durationMinutes, learned.durationMinutes, 'duration', 60);
  const location = pick(parsed.location, learned.location, 'location', null);
  // A past event saved before this rule ("Party at Nathan's house") can bring the place back as a learned default.
  const title = splitLocation(parsed.title, location)?.title ?? parsed.title;
  // An exact same-name match wins; then Gemini's pick from saved colors (by meaning) and similar past events.
  // Only when Gemini didn't answer (off, or down: the rule parser never sets color), a saved color named in the title.
  const color = learned.color ?? (parsed.color !== undefined ? parsed.color : matchSavedColor(title, saved ?? [])) ?? null;
  if (color) filled.push('color');
  const start = zonedToUtc(date, time, tz);
  const end = new Date(start.getTime() + duration * 60_000);
  return {
    action: 'add', type: 'event', title, kind: 'event', date, time, startsAt: start.toISOString(),
    durationMinutes: duration, location, color, class: null, filled, summary: summarize({ title, date, location, start, end }, today, tz),
  };
}

/** The one existing item a "done" sentence means (see `chooseDone`). */
async function planDone(db: Db, userId: string, text: string, parsed: QuickAddParse, rule: QuickAddParse, everyClass: CurrentClass[], tz: string, today: string, now: Date): Promise<QuickAddDonePlan> {
  const pick = await findDone(db, userId, prepareDone(text, parsed, rule, everyClass, tz, now));
  if (pick.done) throw new HttpError(409, `${pick.title} is already done.`);
  const { type, id, title, date, startsAt, perOccurrence, times } = pick;
  const label = type === 'class' ? shortName(title) : title;
  return { action: 'done', type, id, title, date, startsAt, perOccurrence, ...(times ? { times } : {}), summary: summarize({ title: `Marked done: ${label}`, date }, today, tz) };
}

/** A sentence queued offline is read as of when it was typed: up to a week back, never in the future. */
export const TYPED_AT_MAX_AGE_MS = 7 * 86_400_000;
export function typedNow(typedAt: string | undefined, now = new Date()): Date {
  const t = typedAt ? new Date(typedAt) : null;
  if (!t || Number.isNaN(t.getTime()) || t > now || now.getTime() - t.getTime() > TYPED_AT_MAX_AGE_MS) return now;
  return t;
}

/** The Shortcut's "test": writes nothing, but sends the same push a real quick add would, so notifications get checked too. */
export async function quickAddTest(userId: string): Promise<QuickAddTestResult> {
  await getPushSender().send(userId, { title: TEST_SUMMARY, body: '', url: '/settings/shortcut' });
  return { action: 'test', summary: TEST_SUMMARY };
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
    let times: string[] | undefined;
    // Explicit user_id: a service client (token request) has no auth.uid() for the column default.
    if (type === 'class') {
      // One row per meeting; ones already done are left alone, and only the new ones come back for Undo.
      const rows = (plan.times ?? []).map((t) => ({ user_id: userId, class_id: id, occurrence_date: date, occurrence_time: t }));
      const { data, error } = await db.from('occurrence_completions')
        .upsert(rows, { onConflict: 'class_id,event_id,occurrence_date,occurrence_time', ignoreDuplicates: true })
        .select('occurrence_time');
      if (error) throw error;
      times = data.map((r) => r.occurrence_time!.slice(0, 5));
    } else {
      const { error } = perOccurrence
        ? await db.from('occurrence_completions').insert({ user_id: userId, occurrence_date: date, event_id: id })
        : await db.from(type === 'event' ? 'events' : 'coursework').update({ is_completed: true, completed_at: now.toISOString() }).eq('id', id).eq('user_id', userId);
      if (error) throw error;
    }
    const open = type === 'class' ? `class:${id}:${startsAt}` : type === 'event' ? `event:${id}:${date}` : `coursework:${id}`;
    const color = await itemColor(db, userId, type, id);
    return finish(userId, push, { action: 'done', type, id, title, date, summary, filled: [], perOccurrence, ...(times ? { times } : {}), color, url: `/?view=day&date=${date}&open=${open}` });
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
    const color = await itemColor(db, userId, 'class', plan.class!.id);
    return finish(userId, push, { action: 'add', type, id: data.id, title, date, summary, filled, perOccurrence: false, color, url: `/?view=day&date=${date}&open=coursework:${data.id}` });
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
  return finish(userId, push, { action: 'add', type, id: data.id, title, date, summary, filled, perOccurrence: false, color: plan.color, url: `/?view=day&date=${date}&open=event:${data.id}:${date}` });
}

/**
 * The item's color as the calendar draws it: an event's own, a class's, or a coursework item's class's. Null means
 * the default pencil yellow. Read here, not from the page, because the item may be hidden (a full month cell).
 */
async function itemColor(db: Db, userId: string, type: QuickAddResult['type'], id: string): Promise<string | null> {
  if (type === 'event') {
    const { data } = await db.from('events').select('color').eq('id', id).eq('user_id', userId).maybeSingle();
    return data?.color ?? null;
  }
  if (type === 'coursework') {
    const { data } = await db.from('coursework').select('classes(color)').eq('id', id).eq('user_id', userId).maybeSingle();
    return data?.classes?.color ?? null;
  }
  const { data } = await db.from('classes').select('color').eq('id', id).eq('user_id', userId).maybeSingle();
  return data?.color ?? null;
}

async function finish(userId: string, push: boolean, result: QuickAddResult): Promise<QuickAddResult> {
  if (push) await getPushSender().send(userId, { title: result.summary, body: '', url: result.url });
  return result;
}
