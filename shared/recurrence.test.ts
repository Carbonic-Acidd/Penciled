import { describe, expect, it } from 'vitest';
import { classOccurrences, eventOccurrences, type RecurringClass, type RecurringEvent } from './recurrence.js';

const NY = 'America/New_York';
const iso = (d: Date) => d.toISOString();

const cls: RecurringClass = {
  id: 'c1',
  start_date: '2026-01-12',
  end_date: '2026-04-24',
  patterns: [
    { kind: 'meeting', weekdays: [1, 3], start_time: '14:00', end_time: '15:00' },
    { kind: 'meeting', weekdays: [4], start_time: '09:00', end_time: '10:40', location: 'Lab' },
    { kind: 'office_hours', weekdays: [2], start_time: '12:00', end_time: '13:00' },
  ],
};

describe('classOccurrences', () => {
  it('expands several weekly patterns and skips office hours', () => {
    const occ = classOccurrences(cls, '2026-01-12', '2026-01-18', NY);
    expect(occ.map((o) => o.date)).toEqual(['2026-01-12', '2026-01-14', '2026-01-15']);
    expect(occ[2].location).toBe('Lab');
  });

  it('keeps 2pm local across the March DST change (UTC hour shifts)', () => {
    const occ = classOccurrences(cls, '2026-03-02', '2026-03-11', NY).filter((o) => o.location !== 'Lab');
    expect(occ.map((o) => [o.date, iso(o.startsAt)])).toEqual([
      ['2026-03-02', '2026-03-02T19:00:00.000Z'],
      ['2026-03-04', '2026-03-04T19:00:00.000Z'],
      ['2026-03-09', '2026-03-09T18:00:00.000Z'],
      ['2026-03-11', '2026-03-11T18:00:00.000Z'],
    ]);
  });

  it('keeps 2pm local across the November DST change', () => {
    const fall = { ...cls, start_date: '2026-09-01', end_date: '2026-12-10' };
    const occ = classOccurrences(fall, '2026-10-26', '2026-11-04', NY).filter((o) => o.location !== 'Lab');
    expect(occ.map((o) => iso(o.startsAt))).toEqual([
      '2026-10-26T18:00:00.000Z',
      '2026-10-28T18:00:00.000Z',
      '2026-11-02T19:00:00.000Z',
      '2026-11-04T19:00:00.000Z',
    ]);
  });

  it('respects the class date range', () => {
    expect(classOccurrences(cls, '2026-01-01', '2026-01-11', NY)).toEqual([]);
    expect(classOccurrences(cls, '2026-04-20', '2026-05-30', NY).at(-1)!.date).toBe('2026-04-23');
  });
});

describe('eventOccurrences', () => {
  const once: RecurringEvent = { id: 'e1', starts_at: '2026-02-04T00:00:00Z', duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null };

  it('places a one-off event on its local date', () => {
    const occ = eventOccurrences(once, '2026-02-01', '2026-02-07', NY);
    expect(occ).toHaveLength(1);
    expect(occ[0].date).toBe('2026-02-03'); // 7pm Feb 3 in New York
  });

  it('shows a multi-day event on every day it overlaps', () => {
    const trip = { ...once, starts_at: '2026-02-06T19:00:00Z', duration_minutes: 48 * 60 };
    expect(eventOccurrences(trip, '2026-02-07', '2026-02-07', NY)).toHaveLength(1);
    expect(eventOccurrences(trip, '2026-02-09', '2026-02-12', NY)).toHaveLength(0);
  });

  it('repeats weekly on chosen days until the until date, across DST', () => {
    const weekly: RecurringEvent = {
      id: 'e2',
      starts_at: '2026-03-03T00:00:00Z', // Mon Mar 2, 7pm EST
      duration_minutes: 90,
      repeat: 'weekly',
      weekdays: [1, 3],
      repeat_until: '2026-03-11',
    };
    const occ = eventOccurrences(weekly, '2026-02-20', '2026-03-31', NY);
    expect(occ.map((o) => [o.date, iso(o.startsAt)])).toEqual([
      ['2026-03-02', '2026-03-03T00:00:00.000Z'],
      ['2026-03-04', '2026-03-05T00:00:00.000Z'],
      ['2026-03-09', '2026-03-09T23:00:00.000Z'], // still 7pm local, now EDT
      ['2026-03-11', '2026-03-11T23:00:00.000Z'],
    ]);
  });

  it('weekly with no until date is open-ended', () => {
    const weekly: RecurringEvent = { id: 'e3', starts_at: '2026-01-06T17:00:00Z', duration_minutes: 60, repeat: 'weekly', weekdays: [2], repeat_until: null };
    expect(eventOccurrences(weekly, '2027-06-01', '2027-06-30', NY)).toHaveLength(5);
  });
});
