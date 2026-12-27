import { describe, expect, it } from 'vitest';
import { utcToZoned, zonedToUtc } from '../../../shared/time';
import type { CalendarData } from './build-items';
import { clashLine, clashesWith, dayWindow, isPickableDate, plannedTime, takingTime, type Plan } from './clashes';

const NY = 'America/New_York';
const base = { user_id: 'u', created_at: '', updated_at: '' };
const cls = (id: string, name: string, weekdays: number[], start_time: string, end_time: string): CalendarData['classes'][number] => ({
  ...base, id, semester_id: 's', name, color: '#2563eb', start_date: '2027-01-04', end_date: '2027-04-30',
  teacher: null, teacher_email: null, teacher_phone: null, location: null, syllabus_path: null,
  class_patterns: [{ ...base, id: `p-${id}`, class_id: id, kind: 'meeting', weekdays, start_time, end_time, location: null }],
});
const event = (id: string, title: string, date: string, time: string, minutes: number, more: Partial<CalendarData['events'][number]> = {}): CalendarData['events'][number] => ({
  ...base, id, title, starts_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes: minutes, repeat: 'once', weekdays: [], repeat_until: null, timezone: NY,
  color: null, location: null, notes: null, link: null, is_completed: false, completed_at: null, source: 'manual', is_edited: false, ...more,
});
const work = (id: string, kind: string, date: string, time: string, duration_minutes: number | null = null): CalendarData['coursework'][number] => ({
  ...base, id, class_id: 'cs', kind, title: `${kind} ${id}`, due_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes, details: null,
  progress: null, is_completed: false, completed_at: null, source: 'manual', is_edited: false, canvas_assignment_id: null, canvas_url: null, canvas_fingerprint: null,
});
const CS = cls('cs', 'CS 3500 Object-Oriented Design', [1, 4], '11:45:00', '13:25:00');
const calendar = (more: Partial<CalendarData> = {}): CalendarData => ({ classes: [CS], events: [], coursework: [], completions: [], ...more });
const plan = (date: string, from: string, to: string, more: Partial<Plan> = {}, endDate = date): Plan => {
  const startsAt = zonedToUtc(date, from, NY);
  return { id: 'new', starts_at: startsAt.toISOString(), duration_minutes: (zonedToUtc(endDate, to, NY).getTime() - startsAt.getTime()) / 60_000, repeat: 'once', weekdays: [], repeat_until: null, timezone: NY, ...more };
};
const line = (p: Plan, data = calendar(), today = '2027-01-01') => {
  const time = plannedTime(p, NY, today);
  return time && clashLine({ time, clashes: clashesWith(time, takingTime({ data, from: time.date, to: '2027-04-30', tz: NY, except: p.id })), weekly: p.repeat === 'weekly' && (today > utcToZoned(new Date(p.starts_at), NY).date ? 'Next' : 'First'), tz: NY }).replaceAll('\u202f', ' ');
};
const MON = '2027-01-11';
const TUE = '2027-01-12';

describe('what a new time overlaps', () => {
  it('names the one thing it runs into and its time', () => {
    expect(line(plan(MON, '13:00', '14:00'))).toBe('Overlaps CS 3500, 11:45am–1:25pm');
  });

  it('says nothing when the times only touch', () => {
    expect(line(plan(MON, '13:25', '14:00'))).toBe('');
    expect(line(plan(MON, '10:00', '11:45'))).toBe('');
    expect(line(plan(MON, '13:24', '14:00'))).not.toBe('');
  });

  it('names both when there are two, else the first and how many more', () => {
    const events = [event('a', 'Lunch', MON, '13:00', 60), event('b', 'Gym', MON, '14:30', 60), event('c', 'Dinner', MON, '18:00', 60)];
    expect(line(plan(MON, '12:00', '15:00'), calendar({ events }))).toBe('Overlaps CS 3500 and 2 more');
    expect(line(plan(MON, '12:00', '14:00'), calendar({ events }))).toBe('Overlaps CS 3500 and Lunch');
  });

  it('leaves out the event being edited, every week of it', () => {
    const club = event('new', 'Club', '2027-01-04', '17:00', 60, { repeat: 'weekly', weekdays: [1] });
    expect(line(plan(MON, '17:00', '18:00'), calendar({ events: [club] }))).toBe('');
    expect(line(plan(MON, '17:00', '18:00', { id: 'other' }), calendar({ events: [club] }))).toBe('Overlaps Club, 5pm–6pm');
  });

  it('treats work due at a time as no overlap, and an exam as one', () => {
    const night = plan(MON, '23:00', '23:59');
    expect(line(plan(MON, '23:00', '00:00', {}, TUE), calendar({ coursework: [work('hw', 'assignment', MON, '23:59')] }))).toBe('');
    expect(line(night, calendar({ coursework: [work('x', 'exam', MON, '22:00', 90)] }))).toBe('Overlaps exam x, 10pm–11:30pm');
  });

  it('names the exam, not the class it replaces', () => {
    expect(line(plan(MON, '12:00', '13:00'), calendar({ coursework: [work('x', 'exam', MON, '11:45', 100)] }))).toBe('Overlaps exam x, 11:45am–1:25pm');
  });

  it('skips what is done or canceled, because its time is free', () => {
    const completions = [{ id: 'd', user_id: 'u', created_at: '', class_id: 'cs', event_id: null, occurrence_date: MON, occurrence_time: '11:45:00' }];
    expect(line(plan(MON, '12:00', '13:00'), calendar({ completions }))).toBe('');
    expect(line(plan('2027-01-14', '12:00', '13:00'), calendar({ completions }))).toBe('Overlaps CS 3500, 11:45am–1:25pm');
  });

  it('sees both sides of midnight, and says the day when it is not the picked one', () => {
    const events = [event('late', 'Night shift', MON, '22:00', 240), event('early', 'Flight', TUE, '05:00', 60)];
    expect(line(plan(TUE, '01:00', '01:30'), calendar({ events }))).toBe('Overlaps Night shift, Mon 10pm–2am');
    expect(line(plan(MON, '23:00', '01:00', {}, TUE), calendar({ events }))).toBe('Overlaps Night shift, 10pm–2am');
    expect(line(plan(MON, '20:00', '05:30', {}, TUE), calendar({ events: [events[1]] }))).toBe('Overlaps Flight, Tue 5am–6am');
  });

  it('counts a trip of days with a start time, but not a whole-day note', () => {
    const trip = event('trip', 'Trip', '2027-01-08', '14:00', 5 * 1440);
    const birthday = event('bday', 'Birthday', TUE, '00:00', 1440);
    expect(line(plan(TUE, '12:00', '13:00'), calendar({ events: [trip] }))).toBe('Overlaps Trip');
    expect(line(plan(TUE, '12:00', '13:00'), calendar({ events: [birthday] }))).toBe('');
  });

  it('checks every day of a new event that runs for days', () => {
    expect(line(plan('2027-01-09', '09:00', '12:00', {}, MON))).toBe('Overlaps CS 3500, Mon 11:45am–1:25pm');
  });

  it('compares instants on the days the clocks change', () => {
    const night = [event('n', 'Night shift', '2027-03-14', '00:00', 120)];
    expect(line(plan('2027-03-14', '03:00', '04:00'), calendar({ events: night }))).toBe('');
    expect(line(plan('2027-03-14', '01:30', '03:30'), calendar({ events: night }))).toBe('Overlaps Night shift, 12am–3am');
    const fallBack = [event('f', 'Night shift', '2027-11-07', '00:00', 180)];
    expect(line(plan('2027-11-07', '02:00', '03:00'), { ...calendar({ events: fallBack }), classes: [] })).toBe('');
  });
});

describe('a weekly event is checked on one day only', () => {
  it('names that day whether or not it overlaps', () => {
    expect(line(plan(MON, '13:00', '14:00', { repeat: 'weekly', weekdays: [1] }))).toBe('Mon, Jan 11 overlaps CS 3500, 11:45am–1:25pm');
    expect(line(plan(MON, '15:00', '16:00', { repeat: 'weekly', weekdays: [1] }))).toBe('First on Mon, Jan 11');
  });

  it('uses the first picked weekday when the start date is not one', () => {
    expect(line(plan(TUE, '13:00', '14:00', { repeat: 'weekly', weekdays: [4] }))).toBe('Thu, Jan 14 overlaps CS 3500, 11:45am–1:25pm');
  });

  it('uses the next meeting, today included, once the series is under way', () => {
    const club = plan('2026-09-07', '13:00', '14:00', { repeat: 'weekly', weekdays: [1] });
    expect(line(club, calendar(), TUE)).toBe('Mon, Jan 18 overlaps CS 3500, 11:45am–1:25pm');
    expect(line(club, calendar(), MON)).toBe('Mon, Jan 11 overlaps CS 3500, 11:45am–1:25pm');
    expect(line(plan('2026-09-07', '15:00', '16:00', { repeat: 'weekly', weekdays: [1] }), calendar(), TUE)).toBe('Next on Mon, Jan 18');
    expect(plannedTime(plan('2026-09-07', '22:00', '02:00', { repeat: 'weekly', weekdays: [1] }, '2026-09-08'), NY, TUE)?.date).toBe('2027-01-18');
  });

  it('checks a one-time event on its own day, past or not', () => {
    expect(line(plan(MON, '13:00', '14:00'), calendar(), '2027-02-01')).toBe('Overlaps CS 3500, 11:45am–1:25pm');
  });

  it('has nothing to check when it ends before it starts repeating', () => {
    expect(plannedTime(plan(TUE, '13:00', '14:00', { repeat: 'weekly', weekdays: [4], repeat_until: '2027-01-13' }), NY, '2027-01-01')).toBeNull();
  });
});

describe('a time that cannot be checked', () => {
  it('is none at all when the end is not after the start, for whole days, or past a month', () => {
    expect(plannedTime(plan(MON, '14:00', '13:00'), NY, '2027-01-01')).toBeNull();
    expect(plannedTime(plan(MON, '14:00', '14:00'), NY, '2027-01-01')).toBeNull();
    expect(plannedTime(plan(MON, '00:00', '00:00', {}, '2027-01-13'), NY, '2027-01-01')).toBeNull();
    expect(plannedTime(plan(MON, '09:00', '09:00', {}, '2027-03-13'), NY, '2027-01-01')).toBeNull();
  });

  it.each([['', false], ['0002-01-11', false], ['20270-01-11', false], ['garbage', false], [MON, true]])('date %j is pickable: %s', (date, expected) => {
    expect(isPickableDate(date)).toBe(expected);
  });
});

describe('the hours drawn', () => {
  const hours = (...spans: [string, string, string, string][]) => {
    const { startsAt, endsAt } = dayWindow(MON, spans.map(([d1, t1, d2, t2]) => ({ startsAt: zonedToUtc(d1, t1, NY), endsAt: zonedToUtc(d2, t2, NY) })), NY);
    return [startsAt, endsAt].map((d) => d.toLocaleTimeString('en-US', { timeZone: NY, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }));
  };
  it('are 8am to 8pm, and stretch to whole hours around anything outside them', () => {
    expect(hours([MON, '10:00', MON, '11:00'])).toEqual(['08:00', '20:00']);
    expect(hours([MON, '06:30', MON, '07:00'], [MON, '20:00', MON, '21:30'])).toEqual(['06:00', '22:00']);
  });
  it('stop at midnight on both sides', () => {
    expect(hours([MON, '22:00', TUE, '02:00'])).toEqual(['08:00', '00:00']);
    expect(hours(['2027-01-10', '23:00', MON, '01:00'])).toEqual(['00:00', '20:00']);
  });
  it('do not stretch for a trip that covers the whole day', () => {
    expect(hours(['2027-01-08', '14:00', '2027-01-13', '14:00'])).toEqual(['08:00', '20:00']);
  });
});
