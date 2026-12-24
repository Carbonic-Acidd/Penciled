// Completion rules (CLAUDE.md): completed items render faded and are excluded from the ICS feed.
// Coursework and one-off events complete as a whole; weekly events complete per occurrence date, and classes per
// meeting (date + local start time), so a class that meets twice a day completes one meeting at a time.

import { weekdayOf } from './time.js';

export type CompletionRow = { class_id: string | null; event_id: string | null; occurrence_date: string; occurrence_time?: string | null };

/** "HH:MM" of a Postgres time ("10:30:00") or a pattern start time ("10:30"). */
export const hhmm = (time: string): string => time.slice(0, 5);

/** `time` (a class meeting's local start) is given for classes only. */
export function completionKey(itemId: string, date: string, time?: string | null): string {
  return time ? `${itemId}:${date}:${hhmm(time)}` : `${itemId}:${date}`;
}

export function completionSet(rows: CompletionRow[]): Set<string> {
  return new Set(rows.map((r) => completionKey((r.class_id ?? r.event_id)!, r.occurrence_date, r.occurrence_time)));
}

/** Whether an item is stored as per-occurrence completions rather than a single is_completed flag. */
export function isPerOccurrence(item: { source: 'class' } | { source: 'event'; repeat: string } | { source: 'coursework' }): boolean {
  return item.source === 'class' || (item.source === 'event' && item.repeat === 'weekly');
}

/** `time` is the class meeting's local start time ("HH:MM"); ignored for events and coursework. */
export function isOccurrenceCompleted(
  item: { source: 'class' } | { source: 'event'; repeat: string; is_completed: boolean } | { source: 'coursework'; is_completed: boolean },
  itemId: string,
  date: string,
  completions: Set<string>,
  time?: string,
): boolean {
  if (isPerOccurrence(item)) return completions.has(completionKey(itemId, date, item.source === 'class' ? time : null));
  return 'is_completed' in item && item.is_completed;
}

/** Dates of completed occurrences for one recurring item (ICS EXDATE list); for a class, of the meeting starting at `time`. */
export function completedDates(itemId: string, rows: CompletionRow[], time?: string): string[] {
  return rows
    .filter((r) => (r.class_id ?? r.event_id) === itemId && (!time || (!!r.occurrence_time && hhmm(r.occurrence_time) === hhmm(time))))
    .map((r) => r.occurrence_date)
    .sort();
}

export type Meeting = { kind: string; weekdays: number[]; start_time: string; was?: { weekdays: number[]; start_time: string } };

export function rekeyCompletions(
  meetings: Meeting[],
  rows: { id: string; occurrence_date: string; occurrence_time: string | null }[],
  moved: ReadonlySet<string> = new Set(),
): { to: string; ids: string[] }[] {
  const held = new Set(rows.flatMap((r) => (r.occurrence_time ? [`${r.occurrence_date} ${hhmm(r.occurrence_time)}`] : [])));
  let pending = rows.flatMap((r) => {
    if (!r.occurrence_time || moved.has(r.id)) return [];
    const day = weekdayOf(r.occurrence_date);
    const time = hhmm(r.occurrence_time);
    const m = meetings.find((p) => p.kind === 'meeting' && p.was && hhmm(p.was.start_time) === time && p.was.weekdays.includes(day) && p.weekdays.includes(day));
    const to = m ? hhmm(m.start_time) : time;
    return to === time ? [] : [{ id: r.id, to, from: `${r.occurrence_date} ${time}`, at: `${r.occurrence_date} ${to}` }];
  });
  const steps: { to: string; ids: string[] }[] = [];
  for (;;) {
    const round = pending.filter((m, i) => !held.has(m.at) && pending.findIndex((n) => n.at === m.at) === i);
    if (!round.length) return steps;
    for (const m of round) {
      held.delete(m.from);
      held.add(m.at);
    }
    for (const to of new Set(round.map((m) => m.to))) steps.push({ to, ids: round.filter((m) => m.to === to).map((m) => m.id) });
    pending = pending.filter((m) => !round.includes(m));
  }
}
