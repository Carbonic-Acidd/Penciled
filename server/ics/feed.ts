import type { Db } from '../supabase.js';
import { buildIcs } from './build-ics.js';

/** The user's whole calendar as ICS. Service client: every query filters by user_id. */
export async function icsForUser(service: Db, userId: string, now = new Date()): Promise<string> {
  // shortcut: the feed includes all items ever (no date window); fine for a student's few hundred items.
  const [profile, classes, events, coursework, completions] = await Promise.all([
    service.from('profiles').select('timezone').eq('user_id', userId).single(),
    service.from('classes').select('id, name, location, start_date, end_date, class_patterns(id, kind, weekdays, start_time, end_time, location)').eq('user_id', userId),
    service.from('events').select('id, title, starts_at, duration_minutes, repeat, weekdays, repeat_until, location, notes, link, is_completed').eq('user_id', userId),
    service.from('coursework').select('id, title, kind, due_at, duration_minutes, details, canvas_url, is_completed, class_id').eq('user_id', userId), // done ones too: a done exam still takes its class's place
    service.from('occurrence_completions').select('class_id, event_id, occurrence_date, occurrence_time').eq('user_id', userId),
  ]);
  for (const r of [profile, classes, events, coursework, completions]) if (r.error) throw r.error;
  const classNames = new Map(classes.data!.map((c) => [c.id, c.name]));
  return buildIcs({
    tz: profile.data!.timezone,
    now,
    classes: classes.data!,
    events: events.data!,
    coursework: coursework.data!.map((c) => ({ ...c, className: classNames.get(c.class_id) })),
    completions: completions.data!,
  });
}
