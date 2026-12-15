import { describe, expect, it } from 'vitest';
import { completedDates, completionSet, isOccurrenceCompleted } from './completion.js';

const rows = [
  { class_id: 'c1', event_id: null, occurrence_date: '2026-03-09' },
  { class_id: null, event_id: 'e1', occurrence_date: '2026-03-10' },
];
const set = completionSet(rows);

describe('completion rules', () => {
  it('completes a class only for that date', () => {
    expect(isOccurrenceCompleted({ source: 'class' }, 'c1', '2026-03-09', set)).toBe(true);
    expect(isOccurrenceCompleted({ source: 'class' }, 'c1', '2026-03-11', set)).toBe(false);
  });

  it('completes a weekly event per date, ignoring is_completed', () => {
    expect(isOccurrenceCompleted({ source: 'event', repeat: 'weekly', is_completed: false }, 'e1', '2026-03-10', set)).toBe(true);
    expect(isOccurrenceCompleted({ source: 'event', repeat: 'weekly', is_completed: true }, 'e1', '2026-03-17', set)).toBe(false);
  });

  it('uses is_completed for one-off events and coursework', () => {
    expect(isOccurrenceCompleted({ source: 'event', repeat: 'once', is_completed: true }, 'e9', '2026-03-10', set)).toBe(true);
    expect(isOccurrenceCompleted({ source: 'coursework', is_completed: false }, 'w1', '2026-03-10', set)).toBe(false);
  });

  it('lists completed dates for EXDATE', () => {
    expect(completedDates('c1', rows)).toEqual(['2026-03-09']);
  });
});
