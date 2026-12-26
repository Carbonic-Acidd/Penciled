import type { Db } from '../db.js';
import { buildIcs } from './build-ics.js';

export async function icsForUser(db: Db, userId: string, now = new Date()): Promise<string> {
  const [profile, classes, events, coursework, completions] = await Promise.all([
    db.from('profiles').select('timezone').eq('user_id', userId).single(),
    db.from('classes').select('id, name, location, start_date, end_date, class_patterns(id, kind, weekdays, start_time, end_time, location)').eq('user_id', userId),
    db.from('events').select('id, title, starts_at, duration_minutes, repeat, weekdays, repeat_until, timezone, location, notes, link, is_completed').eq('user_id', userId),
    db.from('coursework').select('id, title, kind, due_at, duration_minutes, details, canvas_url, is_completed, class_id').eq('user_id', userId).order('id'),
    db.from('occurrence_completions').select('class_id, event_id, occurrence_date, occurrence_time').eq('user_id', userId).order('id'),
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
