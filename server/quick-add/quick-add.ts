import type { QuickAddPlan, QuickAddResult } from '../../shared/quick-add.js';
import { todayIn, utcToZoned, zonedToUtc } from '../../shared/time.js';
import { getPushSender } from '../push/sender.js';
import type { Db } from '../supabase.js';
import { colorChoices, learnDefaults } from './learned-defaults.js';
import { parseRule } from './parse-rule.js';
import { parseQuickAdd } from './parser.js';

const GENERIC_WORDS = new Set(['intro', 'introduction', 'first', 'year', 'design', 'object', 'oriented', 'fundamentals', 'principles', 'class', 'course', 'section']);

/** Find the class a sentence refers to: by course code ("CS 3500", "cs3500") or a distinctive name word ("Physics"). */
export function matchClass<T extends { id: string; name: string }>(text: string, classes: T[]): T | undefined {
  const squashed = text.toLowerCase().replace(/\s+/g, '');
  const words = new Set(text.toLowerCase().match(/\p{L}+/gu) ?? []);
  return (
    classes.find((c) => {
      const code = c.name.match(/^([A-Za-z]{2,5})\s*(\d{4})/);
      return code && squashed.includes(`${code[1]}${code[2]}`.toLowerCase());
    }) ??
    classes.find((c) =>
      (c.name.toLowerCase().match(/\p{L}+/gu) ?? []).some((w) => w.length >= 5 && !GENERIC_WORDS.has(w) && words.has(w)),
    )
  );
}

function summaryTime(start: Date, end: Date | null, tz: string): string {
  const day = start.toLocaleDateString('en-US', { timeZone: tz, weekday: 'short' });
  const t = (d: Date) => d.toLocaleTimeString('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).replace(':00', '').replace(' ', '').toLowerCase();
  return end ? `${day} ${t(start)}–${t(end)}` : `${day} ${t(start)}`;
}

/**
 * Work out what one sentence would add for `userId`, without writing anything.
 * `rulesOnly` skips Gemini (the live preview runs on every pause in typing; free-tier quota is for real adds).
 * `db` may be a service client (token auth), so every query filters by user_id.
 */
export async function planQuickAdd(db: Db, userId: string, text: string, { now = new Date(), rulesOnly = false } = {}): Promise<QuickAddPlan> {
  const [{ data: profile }, { data: past }, { data: saved }] = await Promise.all([
    db.from('profiles').select('timezone').eq('user_id', userId).single(),
    db.from('events').select('title, starts_at, duration_minutes, location, color').eq('user_id', userId).order('starts_at', { ascending: false }).limit(300),
    db.from('saved_colors').select('name, hex').eq('user_id', userId).order('created_at'),
  ]);
  const tz = profile?.timezone ?? 'America/New_York';
  const today = todayIn(tz, now);
  const parsed = rulesOnly ? parseRule(text, now, tz) : await parseQuickAdd(text, now, tz, colorChoices(saved ?? [], past ?? []));

  if (parsed.kind !== 'event') {
    const { data: classes } = await db.from('classes').select('id, name').eq('user_id', userId).gte('end_date', today);
    const cls = matchClass(text, classes ?? []);
    if (cls) {
      const date = parsed.date ?? today;
      const time = parsed.time ?? (parsed.kind === 'exam' ? '09:00' : '23:59');
      const due = zonedToUtc(date, time, tz);
      const summary = `${parsed.title} · ${cls.name} · ${parsed.kind === 'exam' ? '' : 'due '}${summaryTime(due, null, tz)}`;
      return {
        type: 'coursework', title: parsed.title, kind: parsed.kind, date, time, startsAt: due.toISOString(),
        durationMinutes: parsed.kind === 'exam' ? parsed.durationMinutes : null, location: null, color: null,
        class: { id: cls.id, name: cls.name }, filled: [], summary,
      };
    }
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
  const summary = [parsed.title, summaryTime(start, new Date(start.getTime() + duration * 60_000), tz), location].filter(Boolean).join(' · ');
  return {
    type: 'event', title: parsed.title, kind: 'event', date, time, startsAt: start.toISOString(),
    durationMinutes: duration, location, color, class: null, filled, summary,
  };
}

/**
 * Turn one sentence into a calendar item for `userId` and write it immediately (quick adds skip review).
 * `push` sends the confirmation notification; the in-app bar turns it off since it shows a toast.
 */
export async function quickAdd(db: Db, userId: string, text: string, { now = new Date(), push = true } = {}): Promise<QuickAddResult> {
  const plan = await planQuickAdd(db, userId, text, { now });
  const { type, title, date, summary, filled } = plan;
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
    return finish(userId, push, { type, id: data.id, title, date, summary, filled, url: `/?view=day&date=${date}&open=coursework:${data.id}` });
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
  return finish(userId, push, { type, id: data.id, title, date, summary, filled, url: `/?view=day&date=${date}&open=event:${data.id}:${date}` });
}

async function finish(userId: string, push: boolean, result: QuickAddResult): Promise<QuickAddResult> {
  if (!push) return result;
  const body = result.filled.length ? `Filled from past events: ${result.filled.join(', ')}. Tap to view or undo.` : 'Tap to view or undo.';
  await getPushSender().send(userId, { title: `Added: ${result.summary}`, body, url: result.url });
  return result;
}
