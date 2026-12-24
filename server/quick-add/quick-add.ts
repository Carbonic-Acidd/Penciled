import { undoItems } from '../../shared/quick-add-undo.js';
import { MAX_REQUESTS, TEST_SUMMARY, UNCLEAR_MESSAGE, type QuickAddDonePlan, type QuickAddItem, type QuickAddParse, type QuickAddPlan, type QuickAddPlans, type QuickAddResult, type QuickAddTestResult } from '../../shared/quick-add.js';
import { snapToMeeting } from '../../shared/replace-class.js';
import { daysBetween, todayIn, utcToZoned, zonedToUtc } from '../../shared/time.js';
import { geminiEnabled } from '../gemini.js';
import { HttpError } from '../http.js';
import { getPushSender } from '../push/sender.js';
import type { Db } from '../supabase.js';
import { colorChoices, learnDefaults, matchSavedColor } from './learned-defaults.js';
import { matchClass } from './match-class.js';
import { doneFallback } from './parse-rule.js';
import { parseRequests, type QuickAddRequest } from './parser.js';
import { findDone, prepareDone, shortName, spanLabel, type CurrentClass } from './plan-done.js';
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

type Context = {
  tz: string;
  today: string;
  now: Date;
  rulesOnly: boolean;
  past: PastEvent[];
  saved: { name: string; hex: string }[];
  classes: CurrentClass[];
  everyClass: CurrentClass[];
};
type PastEvent = Parameters<typeof learnDefaults>[1][number];

async function loadContext(db: Db, userId: string, now: Date, rulesOnly: boolean): Promise<Context> {
  const [{ data: profile }, { data: past }, { data: saved }, { data: allClasses }] = await Promise.all([
    db.from('profiles').select('timezone').eq('user_id', userId).single(),
    db.from('events').select('title, starts_at, duration_minutes, location, color').eq('user_id', userId).order('starts_at', { ascending: false }).limit(300),
    db.from('saved_colors').select('name, hex').eq('user_id', userId).order('created_at'),
    db.from('classes').select('id, name, start_date, end_date, class_patterns(kind, weekdays, start_time, end_time)').eq('user_id', userId),
  ]);
  const tz = profile?.timezone ?? 'America/New_York';
  const today = todayIn(tz, now);
  const everyClass: CurrentClass[] = (allClasses ?? []).map(({ class_patterns, ...c }) => ({ ...c, patterns: class_patterns }));
  return { tz, today, now, rulesOnly, past: past ?? [], saved: saved ?? [], classes: everyClass.filter((c) => c.end_date >= today), everyClass };
}

export async function planQuickAdd(db: Db, userId: string, text: string, { now = new Date(), rulesOnly = false } = {}): Promise<QuickAddPlans> {
  const ctx = await loadContext(db, userId, now, rulesOnly);
  const requests = await parseRequests(text, now, ctx.tz, colorChoices(ctx.saved, ctx.past), ctx.classes.map(({ id, name }) => ({ id, name })), { rulesOnly });
  if (requests.length > MAX_REQUESTS) throw new HttpError(422, `That’s more than ${MAX_REQUESTS} things at once, so nothing was added. Send them in two goes.`);
  const plans: QuickAddPlan[] = [];
  let alreadyDone: HttpError | null = null;
  for (const request of requests) {
    try {
      plans.push(...(await planRequest(db, userId, request, ctx)));
    } catch (e) {
      if (!(e instanceof HttpError) || requests.length === 1) throw e;
      if (e.status === 409) alreadyDone ??= e;
      else throw new HttpError(e.status, `“${request.said}”: ${e.message}`);
    }
  }
  const unique = mergePlans(plans);
  if (!unique.length) throw alreadyDone ?? new HttpError(422, UNCLEAR_MESSAGE);
  return { ...unique[0], summary: summarizeAll(unique, ctx.today, ctx.tz), plans: unique, details: [], assumptions: [] };
}

async function planRequest(db: Db, userId: string, { said: text, parsed: given, rule }: QuickAddRequest, ctx: Context): Promise<QuickAddPlan[]> {
  const { tz, today, now, rulesOnly, past, saved, classes, everyClass } = ctx;
  let parsed = given;
  if (parsed.intent === 'unclear' && rule.intent === 'done' && matchClass(text, classes)) parsed = rule;
  if (parsed.intent === 'unclear') throw new HttpError(422, UNCLEAR_MESSAGE);
  if (parsed.intent === 'done') {
    try {
      return await planDone(db, userId, text, parsed, rule, everyClass, tz, today, now);
    } catch (e) {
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
    const slot = snapToMeeting({ kind: parsed.kind, due_at: given.toISOString(), duration_minutes: length }, cls, tz, parsed.time != null);
    const due = slot ? new Date(slot.due_at) : given;
    const time = utcToZoned(due, tz).time;
    const duration = slot ? slot.duration_minutes : length;
    const end = slot ? slot.meeting.endsAt : duration ? new Date(due.getTime() + duration * 60_000) : null;
    return [{
      action: 'add', type: 'coursework', title: parsed.title, kind: parsed.kind, date, time, startsAt: due.toISOString(),
      durationMinutes: duration, location: null, color: null, class: { id: cls.id, name: cls.name }, filled: [],
      summary: summarize({ title: parsed.title, date, due: parsed.kind !== 'exam' && !slot, start: due, end }, today, tz),
    }];
  }

  const split = splitLocation(parsed.title, parsed.location) ?? (parsed.location ? null : splitLocation(parsed.title, rule.location, { atOnly: true }));
  if (split) parsed = { ...parsed, title: split.title, location: parsed.location ?? split.location };
  const learned = learnDefaults(parsed.title, past, tz);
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
  const title = splitLocation(parsed.title, location)?.title ?? parsed.title;
  const color = learned.color ?? (parsed.color !== undefined ? parsed.color : matchSavedColor(title, saved)) ?? null;
  if (color) filled.push('color');
  const start = zonedToUtc(date, time, tz);
  const end = new Date(start.getTime() + duration * 60_000);
  return [{
    action: 'add', type: 'event', title, kind: 'event', date, time, startsAt: start.toISOString(),
    durationMinutes: duration, location, color, class: null, filled, summary: summarize({ title, date, location, start, end }, today, tz),
  }];
}

async function planDone(db: Db, userId: string, text: string, parsed: QuickAddParse, rule: QuickAddParse, everyClass: CurrentClass[], tz: string, today: string, now: Date): Promise<QuickAddDonePlan[]> {
  const picks = await findDone(db, userId, prepareDone(text, parsed, rule, everyClass, tz, now));
  if (picks.length === 1 && picks[0].done) throw new HttpError(409, `${picks[0].title} is already done.`);
  return picks.map(({ type, id, title, date, startsAt, perOccurrence, times }) => {
    const label = type === 'class' ? shortName(title) : title;
    return { action: 'done', type, id, title, date, startsAt, perOccurrence, ...(times ? { times } : {}), summary: summarize({ title: `Marked done: ${label}`, date }, today, tz) };
  });
}

function mergePlans(plans: QuickAddPlan[]): QuickAddPlan[] {
  const merged: QuickAddPlan[] = [];
  for (const plan of plans) {
    const same = plan.action === 'done' ? merged.find((p): p is QuickAddDonePlan => p.action === 'done' && p.type === plan.type && p.id === plan.id && p.date === plan.date) : undefined;
    if (!same) merged.push(plan);
    else if (same.times && plan.action === 'done' && plan.times) same.times = [...new Set([...same.times, ...plan.times])].sort();
  }
  return merged;
}

export function summarizeAll(plans: QuickAddPlan[], today: string, tz: string): string {
  if (plans.length === 1) return plans[0].summary;
  const groups = new Map<string, QuickAddDonePlan[]>();
  for (const p of plans) if (p.action === 'done') groups.set(`${p.type}:${p.id}`, [...(groups.get(`${p.type}:${p.id}`) ?? []), p]);
  const dayWord = (date: string) => summarize({ title: '', date }, today, tz) || 'today';
  const done = [...groups.values()].map((group) => {
    const label = group[0].type === 'class' ? shortName(group[0].title) : group[0].title;
    const dates = group.map((p) => p.date).sort();
    if (dates.length <= 3) return `${label} ${dates.map(dayWord).join(', ')}`;
    return `${label}, ${dates.length} ${group[0].type === 'class' ? 'classes' : 'times'} ${spanLabel({ from: dates[0], to: dates[dates.length - 1] })}`;
  });
  const added = plans.filter((p) => p.action === 'add').map((p) => `Added ${p.summary}`);
  return [done.length ? `Marked done: ${done.join('; ')}` : '', ...added].filter(Boolean).join(' · ');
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

export async function quickAdd(db: Db, userId: string, text: string, { now = new Date(), push = true } = {}): Promise<QuickAddResult> {
  const { plans, summary } = await planQuickAdd(db, userId, text, { now });
  const items: QuickAddItem[] = [];
  try {
    for (const plan of plans) items.push(await write(db, userId, plan, now));
  } catch (e) {
    const undone = await undoItems(db, items, userId);
    if (undone) console.error('[quick-add] couldn’t take back a partial write', undone);
    throw e;
  }
  return finish(userId, push, { ...items[0], summary: items.length > 1 ? summary : items[0].summary, items, undo: [], details: [], assumptions: [] });
}

async function write(db: Db, userId: string, plan: QuickAddPlan, now: Date): Promise<QuickAddItem> {
  const { title, date, summary } = plan;

  if (plan.action === 'done') {
    const { type, id, startsAt, perOccurrence } = plan;
    let times: string[] | undefined;
    if (type === 'class') {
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
    return { action: 'done', type, id, title, date, summary, filled: [], perOccurrence, ...(times ? { times } : {}), color, url: `/?view=day&date=${date}&open=${open}` };
  }

  if (plan.action !== 'add') throw new Error('not built');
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
    return { action: 'add', type, id: data.id, title, date, summary, filled, perOccurrence: false, color, url: `/?view=day&date=${date}&open=coursework:${data.id}` };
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
  return { action: 'add', type, id: data.id, title, date, summary, filled, perOccurrence: false, color: plan.color, url: `/?view=day&date=${date}&open=event:${data.id}:${date}` };
}

/**
 * The item's color as the calendar draws it: an event's own, a class's, or a coursework item's class's. Null means
 * the default pencil yellow. Read here, not from the page, because the item may be hidden (a full month cell).
 */
async function itemColor(db: Db, userId: string, type: QuickAddItem['type'], id: string): Promise<string | null> {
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
