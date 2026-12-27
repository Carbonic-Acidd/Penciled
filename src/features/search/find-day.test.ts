import { afterEach, describe, expect, it, vi } from 'vitest';
import { dateReadings, parseRule } from '../../../server/quick-add/parse-rule';
import { addDays, weekdayOf, zonedToUtc } from '../../../shared/time';
import type { CalendarData } from '../../lib/build-items';
import { findDay, itemsOn } from './find-day';

const NY = 'America/New_York';
const TODAY = '2026-12-27';

const day = (query: string, today = TODAY) => {
  const found = findDay(query, today);
  return found?.kind === 'day' ? found.date : found;
};
const month = (query: string, today = TODAY) => {
  const found = findDay(query, today);
  return found?.kind === 'month' ? found.month : found;
};

describe('a day typed into Find', () => {
  it.each([
    ['today', '2026-12-27'], ['tonight', '2026-12-27'], ['tomorrow', '2026-12-28'], ['tmrw', '2026-12-28'], ['tmr', '2026-12-28'], ['yesterday', '2026-12-26'],
    ['sunday', '2026-12-27'], ['sun', '2026-12-27'], ['monday', '2026-12-28'], ['mon', '2026-12-28'], ['tuesday', '2026-12-29'], ['tue', '2026-12-29'], ['tues', '2026-12-29'],
    ['wednesday', '2026-12-30'], ['wed', '2026-12-30'], ['weds', '2026-12-30'], ['thursday', '2026-12-31'], ['thu', '2026-12-31'], ['thur', '2026-12-31'], ['thurs', '2026-12-31'],
    ['friday', '2027-01-01'], ['fri', '2027-01-01'], ['saturday', '2027-01-02'], ['sat', '2027-01-02'],
    ['this fri', '2027-01-01'], ['on friday', '2027-01-01'], ['next friday', '2027-01-01'], ['next sunday', '2027-01-03'], ['last friday', '2026-12-25'], ['last sunday', '2026-12-20'],
    ['mar 20', '2027-03-20'], ['march 20', '2027-03-20'], ['march 20th', '2027-03-20'], ['20 march', '2027-03-20'], ['20th mar', '2027-03-20'], ['jan 1st', '2027-01-01'], ['jan 2nd', '2027-01-02'], ['jan 3rd', '2027-01-03'],
    ['dec 1', '2026-12-01'], ['sept 9', '2026-09-09'], ['jul 4', '2026-07-04'], ['may 5', '2027-05-05'],
    ['mar 20 2026', '2026-03-20'], ['mar 20, 2027', '2027-03-20'], ['20 march 2028', '2028-03-20'],
    ['3/20', '2027-03-20'], ['03/20', '2027-03-20'], ['3/20/27', '2027-03-20'], ['3/20/2027', '2027-03-20'], ['12/31', '2026-12-31'], ['2027-03-20', '2027-03-20'],
    ['feb 29', '2028-02-29'], ['2/29', '2028-02-29'], ['feb 29 2028', '2028-02-29'],
    ['in 1 day', '2026-12-28'], ['in 3 days', '2026-12-30'], ['in 2 weeks', '2027-01-10'], ['in 1 week', '2027-01-03'], ['next week', '2027-01-03'],
    ['  TMRW  ', '2026-12-28'], ['Mar. 20,  2027.', '2027-03-20'], ['Next   Friday', '2027-01-01'], ['FRI.', '2027-01-01'],
  ])('%s is %s', (query, date) => expect(day(query)).toBe(date));

  it.each([
    '', ' ', 'friday lunch', 'lunch friday', 'next', 'week', 'last week', 'this week', 'next month', 'on mar 20', 'fridays', 'frid', 'tom', 'constructor', 'toString',
    'marino', 'ma', 'march madness', 'feb 30', 'feb 29 2027', '2/29/27', '2027-02-29', '2027-02-30', 'apr 31', '13/45', '13/1', '0/5', '3/0', 'jan 0', 'jan 32', '32 jan', '2027-13-01',
    '3/20/7', '3/20/027', '3/', '3-20', '3.20', '20', '2027', 'mar 20 27', 'in days', 'in 3 months', '3 days', 'mar 20th lunch',
  ])('%j is no day', (query) => expect(findDay(query, TODAY)).toBeNull());

  it('counts a bare weekday from today, and "last" from before it', () => {
    expect(day('friday', '2027-01-01')).toBe('2027-01-01');
    expect(day('this friday', '2027-01-01')).toBe('2027-01-01');
    expect(day('next friday', '2027-01-01')).toBe('2027-01-08');
    expect(day('last friday', '2027-01-01')).toBe('2026-12-25');
  });

  it('reads a day without a year as the nearest one, past or future', () => {
    expect(day('dec 27', '2027-01-02')).toBe('2026-12-27');
    expect(day('jan 2')).toBe('2027-01-02');
    expect(day('jun 1')).toBe('2027-06-01');
    expect(day('jul 1')).toBe('2026-07-01');
    expect(day('feb 29', '2025-01-10')).toBe('2024-02-29');
    expect(day('feb 29', '2027-01-10')).toBe('2028-02-29');
  });

  it('stays on the calendar day across daylight saving', () => {
    expect(day('tomorrow', '2027-03-13')).toBe('2027-03-14');
    expect(day('tomorrow', '2027-03-14')).toBe('2027-03-15');
    expect(day('in 1 week', '2027-03-10')).toBe('2027-03-17');
    expect(day('tomorrow', '2026-11-01')).toBe('2026-11-02');
    expect(day('yesterday', '2026-11-02')).toBe('2026-11-01');
    expect(day('next week', '2027-03-10')).toBe('2027-03-14');
  });

  it('reads a bare month as the nearest one, this month first', () => {
    expect(month('march')).toBe('2027-03');
    expect(month('mar')).toBe('2027-03');
    expect(month('MAY')).toBe('2027-05');
    expect(month('december')).toBe('2026-12');
    expect(month('nov')).toBe('2026-11');
    expect(month('jan')).toBe('2027-01');
    expect(month('sept')).toBe('2026-09');
    expect(month('march 2027')).toBe('2027-03');
    expect(month('Mar, 2030')).toBe('2030-03');
  });
});

describe('agrees with quick add', () => {
  afterEach(() => void vi.useRealTimers());

  const fortnight = Array.from({ length: 14 }, (_, i) => addDays('2026-12-24', i));
  const names = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const at = (today: string) => {
    vi.useFakeTimers({ now: zonedToUtc(today, '10:00', NY), toFake: ['Date'] });
    return new Date();
  };

  it('on every weekday phrase, from every weekday', () => {
    for (const today of fortnight) {
      const now = at(today);
      for (const name of names) {
        for (const phrase of [name, `this ${name}`, `next ${name}`, `last ${name}`, `on ${name}`]) {
          expect(`${today} (${weekdayOf(today)}) ${phrase}: ${day(phrase, today)}`).toBe(`${today} (${weekdayOf(today)}) ${phrase}: ${parseRule(`dentist ${phrase}`, now, NY).date}`);
        }
      }
    }
  });

  it('on a month and day without a year', () => {
    for (const today of ['2026-12-27', '2027-03-10', '2027-07-01']) {
      const now = at(today);
      for (const phrase of ['jan 2', 'mar 20', 'jul 1', 'sep 30', 'dec 31']) expect(day(phrase, today)).toBe(dateReadings(`dentist ${phrase}`, now, NY)[0]);
    }
  });
});

const row = { user_id: 'u', created_at: '2026-01-01T00:00:00Z' };
const math = {
  ...row, id: 'math', semester_id: 's', name: 'MATH 2331', color: '#16a34a', location: 'Richards', start_date: '2026-09-01', end_date: '2027-04-30', instructor: null,
  class_patterns: [{ ...row, id: 'p', class_id: 'math', kind: 'meeting', weekdays: [1, 3], start_time: '10:30:00', end_time: '11:35:00', location: null }],
};
const event = (e: object) => ({ ...row, id: 'e', title: 'Dentist', starts_at: '2027-01-04T18:00:00Z', duration_minutes: 60, repeat: 'once', weekdays: [] as number[], repeat_until: null, timezone: null, color: null, location: null, notes: null, is_completed: false, ...e });
const work = (w: object) => ({ ...row, id: 'w', class_id: 'math', kind: 'assignment', title: 'Homework', due_at: '2027-01-05T04:59:00Z', duration_minutes: null, is_completed: false, details: null, ...w });
const on = (date: string, data: { events?: object[]; coursework?: object[]; completions?: object[] }, tz = NY) =>
  itemsOn({ classes: [math], events: [], coursework: [], completions: [], ...data } as unknown as CalendarData, date, tz).map((i) => `${i.title}${i.isCompleted ? ' (done)' : ''}`);

describe('what is on the day', () => {
  it('has class meetings, weekly events and work due 11:59pm on its own day', () => {
    const data = { events: [event({ title: 'Gym', starts_at: '2026-12-07T12:00:00Z', repeat: 'weekly', weekdays: [1] })], coursework: [work({})] };
    expect(on('2027-01-04', data)).toEqual(['Gym', 'MATH 2331', 'Homework']);
    expect(on('2027-01-05', data)).toEqual([]);
    expect(on('2027-01-05', data, 'Europe/London')).toEqual(['Homework']);
  });

  it('has multi-day and overnight events on every day they cover', () => {
    const data = { events: [event({ id: 't', title: 'Trip', starts_at: '2027-01-01T05:00:00Z', duration_minutes: 4320 }), event({ id: 'n', title: 'Night shift', starts_at: '2027-01-02T03:00:00Z', duration_minutes: 180 })] };
    expect(on('2027-01-01', data)).toEqual(['Trip', 'Night shift']);
    expect(on('2027-01-02', data)).toEqual(['Trip', 'Night shift']);
    expect(on('2027-01-03', data)).toEqual(['Trip']);
    expect(on('2027-01-04', data)).toEqual(['MATH 2331']);
  });

  it('has an exam in place of the class meeting, and marks done meetings', () => {
    expect(on('2027-01-04', { coursework: [work({ kind: 'exam', title: 'Midterm', due_at: '2027-01-04T15:45:00Z' })] })).toEqual(['Midterm']);
    expect(on('2027-01-04', { completions: [{ class_id: 'math', event_id: null, occurrence_date: '2027-01-04', occurrence_time: '10:30:00' }] })).toEqual(['MATH 2331 (done)']);
  });
});
