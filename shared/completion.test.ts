import { describe, expect, it } from 'vitest';
import { completedDates, completionSet, isOccurrenceCompleted, rekeyCompletions } from './completion.js';

const rows = [
  { class_id: 'c1', event_id: null, occurrence_date: '2026-03-09', occurrence_time: '10:00:00' },
  { class_id: null, event_id: 'e1', occurrence_date: '2026-03-10' },
];
const set = completionSet(rows);

describe('completion rules', () => {
  it('completes a class only for that meeting', () => {
    expect(isOccurrenceCompleted({ source: 'class' }, 'c1', '2026-03-09', set, '10:00')).toBe(true);
    expect(isOccurrenceCompleted({ source: 'class' }, 'c1', '2026-03-11', set, '10:00')).toBe(false);
    // The same class's 3pm meeting that day stays open.
    expect(isOccurrenceCompleted({ source: 'class' }, 'c1', '2026-03-09', set, '15:00')).toBe(false);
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
    expect(completedDates('c1', rows, '10:00')).toEqual(['2026-03-09']);
    expect(completedDates('c1', rows, '15:00')).toEqual([]);
    expect(completedDates('e1', rows)).toEqual(['2026-03-10']);
  });
});

describe('rekeyCompletions', () => {
  const row = (weekdays: number[], start_time: string, was?: string) => ({ kind: 'meeting', weekdays, start_time, ...(was && { was: { weekdays, start_time: was } }) });
  const done = (id: string, occurrence_date: string, occurrence_time: string) => ({ id, occurrence_date, occurrence_time });

  it('moves a meeting’s done dates to its new start time, on the weekdays it still meets', () => {
    const rows = [done('mon', '2026-03-09', '10:00:00'), done('wed', '2026-03-11', '10:00:00'), done('fri', '2026-03-13', '14:00:00')];
    const lecture = { ...row([1], '11:30'), was: { weekdays: [1, 3], start_time: '10:00:00' } };
    expect(rekeyCompletions([lecture, row([5], '14:00', '14:00:00')], rows)).toEqual([{ to: '11:30', ids: ['mon'] }]);
    expect(rekeyCompletions([row([1, 3], '11:30', '10:00:00')], rows, new Set(['mon']))).toEqual([{ to: '11:30', ids: ['wed'] }]);
  });

  it('two same-day meetings shift together', () => {
    const rows = [done('nine', '2026-03-09', '09:00:00'), done('ten', '2026-03-09', '10:00:00')];
    expect(rekeyCompletions([row([1], '10:00', '09:00'), row([1], '11:00', '10:00')], rows)).toEqual([{ to: '11:00', ids: ['ten'] }, { to: '10:00', ids: ['nine'] }]);
  });

  it('target already taken', () => {
    const rows = [done('lecture', '2026-03-09', '10:00:00'), done('left', '2026-03-09', '11:00:00')];
    expect(rekeyCompletions([row([1], '11:00', '10:00')], rows)).toEqual([]);
  });

  it('only the lab moves', () => {
    const rows = [done('lecture', '2026-03-09', '10:00:00'), done('lab', '2026-03-09', '14:00:00')];
    expect(rekeyCompletions([row([1], '10:00', '10:00'), row([1], '09:00', '14:00'), row([1], '15:00')], rows)).toEqual([{ to: '09:00', ids: ['lab'] }]);
  });
});
