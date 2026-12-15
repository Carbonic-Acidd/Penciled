// Completion rules (CLAUDE.md): completed items render faded and are excluded from the ICS feed.
// Coursework and one-off events complete as a whole; classes and weekly events complete per occurrence date.

export type CompletionRow = { class_id: string | null; event_id: string | null; occurrence_date: string };

export function completionKey(itemId: string, date: string): string {
  return `${itemId}:${date}`;
}

export function completionSet(rows: CompletionRow[]): Set<string> {
  return new Set(rows.map((r) => completionKey((r.class_id ?? r.event_id)!, r.occurrence_date)));
}

/** Whether an item is stored as per-date completions rather than a single is_completed flag. */
export function isPerOccurrence(item: { source: 'class' } | { source: 'event'; repeat: string } | { source: 'coursework' }): boolean {
  return item.source === 'class' || (item.source === 'event' && item.repeat === 'weekly');
}

export function isOccurrenceCompleted(
  item: { source: 'class' } | { source: 'event'; repeat: string; is_completed: boolean } | { source: 'coursework'; is_completed: boolean },
  itemId: string,
  date: string,
  completions: Set<string>,
): boolean {
  if (isPerOccurrence(item)) return completions.has(completionKey(itemId, date));
  return 'is_completed' in item && item.is_completed;
}

/** Dates of completed occurrences for one recurring item (ICS EXDATE list). */
export function completedDates(itemId: string, rows: CompletionRow[]): string[] {
  return rows
    .filter((r) => (r.class_id ?? r.event_id) === itemId)
    .map((r) => r.occurrence_date)
    .sort();
}
