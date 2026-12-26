import { describe, expect, it } from 'vitest';
import { completionDate, classOccurrences, eventOccurrences, type RecurringClass, type RecurringEvent, shownDate, weeklyIn } from './recurrence.js';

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

describe('New York around the 2027 daylight-saving changes', () => {
  const row = (o: { date: string; time?: string; startsAt: Date; endsAt: Date }) => [o.date, o.time, iso(o.startsAt), iso(o.endsAt)];
  const twoPm: RecurringClass = {
    id: 'c27', start_date: '2027-01-11', end_date: '2027-12-10',
    patterns: [{ kind: 'meeting', weekdays: [1, 5], start_time: '14:00:00', end_time: '15:05:00' }],
  };
  const sunday = (start_time: string, end_time: string): RecurringClass => ({
    id: 'c28', start_date: '2027-01-03', end_date: '2027-12-26', patterns: [{ kind: 'meeting', weekdays: [0], start_time, end_time }],
  });
  const weekly = (starts_at: string): RecurringEvent => ({ id: 'e27', starts_at, duration_minutes: 60, repeat: 'weekly', weekdays: [0], repeat_until: null });

  it('a 2pm class stays 2pm local across 2027-03-14, and its UTC instant moves an hour earlier', () => {
    expect(classOccurrences(twoPm, '2027-03-08', '2027-03-19', NY).map(row)).toEqual([
      ['2027-03-08', '14:00', '2027-03-08T19:00:00.000Z', '2027-03-08T20:05:00.000Z'],
      ['2027-03-12', '14:00', '2027-03-12T19:00:00.000Z', '2027-03-12T20:05:00.000Z'],
      ['2027-03-15', '14:00', '2027-03-15T18:00:00.000Z', '2027-03-15T19:05:00.000Z'],
      ['2027-03-19', '14:00', '2027-03-19T18:00:00.000Z', '2027-03-19T19:05:00.000Z'],
    ]);
  });

  it('a 2pm class stays 2pm local across 2027-11-07, and its UTC instant moves an hour later', () => {
    expect(classOccurrences(twoPm, '2027-11-01', '2027-11-12', NY).map(row)).toEqual([
      ['2027-11-01', '14:00', '2027-11-01T18:00:00.000Z', '2027-11-01T19:05:00.000Z'],
      ['2027-11-05', '14:00', '2027-11-05T18:00:00.000Z', '2027-11-05T19:05:00.000Z'],
      ['2027-11-08', '14:00', '2027-11-08T19:00:00.000Z', '2027-11-08T20:05:00.000Z'],
      ['2027-11-12', '14:00', '2027-11-12T19:00:00.000Z', '2027-11-12T20:05:00.000Z'],
    ]);
  });

  it('a meeting at 02:30 on 2027-03-14, a time that does not exist, starts at 03:30 EDT on that date', () => {
    expect(classOccurrences(sunday('02:30:00', '04:00:00'), '2027-03-07', '2027-03-21', NY).map(row)).toEqual([
      ['2027-03-07', '02:30', '2027-03-07T07:30:00.000Z', '2027-03-07T09:00:00.000Z'],
      ['2027-03-14', '02:30', '2027-03-14T07:30:00.000Z', '2027-03-14T08:00:00.000Z'],
      ['2027-03-21', '02:30', '2027-03-21T06:30:00.000Z', '2027-03-21T08:00:00.000Z'],
    ]);
  });

  it('a meeting at 01:30 on 2027-11-07, a time that happens twice, starts at the first one', () => {
    expect(classOccurrences(sunday('01:30:00', '02:30:00'), '2027-10-31', '2027-11-14', NY).map(row)).toEqual([
      ['2027-10-31', '01:30', '2027-10-31T05:30:00.000Z', '2027-10-31T06:30:00.000Z'],
      ['2027-11-07', '01:30', '2027-11-07T05:30:00.000Z', '2027-11-07T07:30:00.000Z'],
      ['2027-11-14', '01:30', '2027-11-14T06:30:00.000Z', '2027-11-14T07:30:00.000Z'],
    ]);
  });

  it('a weekly event at local midnight stays at midnight on its own date across both changes', () => {
    const spring = eventOccurrences(weekly('2027-03-07T05:00:00Z'), '2027-03-07', '2027-03-21', NY);
    expect(spring.map((o) => [o.date, iso(o.startsAt)])).toEqual([
      ['2027-03-07', '2027-03-07T05:00:00.000Z'],
      ['2027-03-14', '2027-03-14T05:00:00.000Z'],
      ['2027-03-21', '2027-03-21T04:00:00.000Z'],
    ]);
    const fall = eventOccurrences(weekly('2027-10-31T04:00:00Z'), '2027-10-31', '2027-11-14', NY);
    expect(fall.map((o) => [o.date, iso(o.startsAt)])).toEqual([
      ['2027-10-31', '2027-10-31T04:00:00.000Z'],
      ['2027-11-07', '2027-11-07T04:00:00.000Z'],
      ['2027-11-14', '2027-11-14T05:00:00.000Z'],
    ]);
  });

  it('a weekly event at 02:30 lands at 03:30 EDT on 2027-03-14', () => {
    const occ = eventOccurrences(weekly('2027-03-07T07:30:00Z'), '2027-03-07', '2027-03-21', NY);
    expect(occ.map((o) => [o.date, iso(o.startsAt)])).toEqual([
      ['2027-03-07', '2027-03-07T07:30:00.000Z'],
      ['2027-03-14', '2027-03-14T07:30:00.000Z'],
      ['2027-03-21', '2027-03-21T06:30:00.000Z'],
    ]);
  });

  it('a one-off event at local midnight is on that date, and one ending at midnight is not on the next', () => {
    const midnight: RecurringEvent = { ...weekly('2027-01-15T05:00:00Z'), repeat: 'once', weekdays: [] };
    expect(eventOccurrences(midnight, '2027-01-14', '2027-01-14', NY)).toEqual([]);
    expect(eventOccurrences(midnight, '2027-01-15', '2027-01-15', NY).map((o) => o.date)).toEqual(['2027-01-15']);
    const late: RecurringEvent = { ...midnight, starts_at: '2027-01-15T04:00:00Z' };
    expect(eventOccurrences(late, '2027-01-14', '2027-01-14', NY).map((o) => o.date)).toEqual(['2027-01-14']);
    expect(eventOccurrences(late, '2027-01-15', '2027-01-15', NY)).toEqual([]);
  });
});

describe('a weekly event seen from another timezone', () => {
  const LONDON = 'Europe/London';
  const show: RecurringEvent = { id: 'e9', starts_at: '2027-01-13T03:00:00Z', duration_minutes: 60, repeat: 'weekly', weekdays: [2], repeat_until: '2027-01-26', timezone: NY };

  it('keeps its hour in its own timezone, so Tuesday 10pm in New York is Wednesday 3am in London, every week', () => {
    const occ = eventOccurrences(show, '2027-01-01', '2027-02-28', LONDON);
    expect(occ.map((o) => [o.date, o.startsAt.toISOString()])).toEqual([
      ['2027-01-13', '2027-01-13T03:00:00.000Z'], ['2027-01-20', '2027-01-20T03:00:00.000Z'], ['2027-01-27', '2027-01-27T03:00:00.000Z'],
    ]);
    expect(eventOccurrences(show, '2027-01-20', '2027-01-20', LONDON)).toHaveLength(1);
    expect(eventOccurrences(show, '2027-01-19', '2027-01-19', LONDON)).toEqual([]);
  });

  it('is found on its own day from the far side of the date line', () => {
    expect(eventOccurrences(show, '2027-01-13', '2027-01-13', 'Pacific/Kiritimati').map((o) => o.date)).toEqual(['2027-01-13']);
    const kiritimati = { ...show, starts_at: '2027-01-12T10:30:00Z', weekdays: [3], timezone: 'Pacific/Kiritimati', repeat_until: null };
    expect(eventOccurrences(kiritimati, '2027-01-11', '2027-01-18', 'Pacific/Pago_Pago').map((o) => o.date)).toEqual(['2027-01-11', '2027-01-18']);
  });

  it('is marked done by the day in its own timezone, and shown on the day here', () => {
    const [first] = eventOccurrences(show, '2027-01-13', '2027-01-13', LONDON);
    expect(completionDate(show, first)).toBe('2027-01-12');
    expect(shownDate(show, '2027-01-12', LONDON)).toBe('2027-01-13');
    expect(shownDate(show, '2027-01-12', NY)).toBe('2027-01-12');
    expect(completionDate({ ...show, repeat: 'once' }, first)).toBe('2027-01-13');
  });

  it('says its weekdays and last day as they are here', () => {
    expect(weeklyIn({ ...show, weekdays: [2, 6] }, LONDON)).toEqual({ weekdays: [0, 3], until: '2027-01-27' });
    expect(weeklyIn(show, NY)).toEqual({ weekdays: [2], until: '2027-01-26' });
    expect(weeklyIn({ ...show, starts_at: '2027-01-13T00:30:00Z' }, 'Africa/Accra').weekdays).toEqual([3]);
    expect(weeklyIn({ ...show, starts_at: '2027-01-13T00:30:00Z' }, 'Africa/Accra', new Date('2027-04-06T23:30:00Z')).weekdays).toEqual([2]);
    expect(weeklyIn({ ...show, timezone: null }, LONDON)).toEqual({ weekdays: [2], until: '2027-01-26' });
  });
});
