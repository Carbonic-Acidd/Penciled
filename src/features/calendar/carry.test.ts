import { describe, expect, it } from 'vitest';
import { addDays, dateRange, utcToZoned, zonedToUtc } from '../../../shared/time';
import { hhmm } from '../../lib/format';
import { buildItems, type CalendarData, type CalendarItem } from './build-items';
import { carriedTo, carryStep, landed, pickUp, type Spot } from './carry';

const NY = 'America/New_York';
const at = (date: string, time: string): Spot => ({ date, minute: Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) });
const week = (sunday: string) => dateRange(sunday, addDays(sunday, 6));

function walk(from: Spot, keys: string, { days = week('2026-12-27'), by = 'time' as 'time' | 'day', tz = NY } = {}) {
  const NAMES: Record<string, string> = { u: 'ArrowUp', d: 'ArrowDown', l: 'ArrowLeft', r: 'ArrowRight' };
  const path = [...keys].reduce<Spot[]>((spots, key) => [...spots, carryStep(spots.at(-1)!, NAMES[key], { from, days, by, tz })], [from]);
  return path.slice(1).map(({ date, minute }) => `${date} ${hhmm(minute)}`);
}

const base = { user_id: 'u', created_at: '', updated_at: '' };
const only = (part: Partial<CalendarData>) => buildItems({ classes: [], events: [], coursework: [], completions: [], ...part }, '2026-01-01', '2027-12-31', NY)[0];
const event = (date: string, time: string, minutes: number, extra: object = {}) => only({
  events: [{
    ...base, id: 'e1', title: 'Trip', starts_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes: minutes, repeat: 'once', weekdays: [], repeat_until: null, timezone: NY,
    color: null, location: null, notes: null, link: null, is_completed: false, completed_at: null, source: 'manual', is_edited: false, ...extra,
  }],
});
const work = (kind: string, date: string, time: string, minutes: number | null = null) => only({
  coursework: [{
    ...base, id: 'w1', class_id: 'c1', kind, title: 'Work', due_at: zonedToUtc(date, time, NY).toISOString(), duration_minutes: minutes, details: null,
    progress: null, is_completed: false, completed_at: null, source: 'manual', is_edited: false, canvas_assignment_id: null, canvas_url: null, canvas_fingerprint: null,
  }],
});

describe('carryStep on the hour grid', () => {
  it('moves by 15 minutes up and down and by a day across, over the new year', () => {
    expect(walk(at('2026-12-31', '15:00'), 'ddurl')).toEqual(['2026-12-31 15:15', '2026-12-31 15:30', '2026-12-31 15:15', '2027-01-01 15:15', '2026-12-31 15:15']);
  });

  it('stays within the days shown', () => {
    expect(walk(at('2027-01-02', '15:00'), 'rl')).toEqual(['2027-01-02 15:00', '2027-01-01 15:00']);
    expect(walk(at('2026-12-31', '15:00'), 'lr', { days: ['2026-12-31'] })).toEqual(['2026-12-31 15:00', '2026-12-31 15:00']);
  });

  it('keeps 11:59pm work on its day and gets its minute back', () => {
    expect(walk(at('2026-12-31', '23:59'), 'ddrlud')).toEqual(['2026-12-31 23:59', '2026-12-31 23:59', '2027-01-01 23:59', '2026-12-31 23:59', '2026-12-31 23:44', '2026-12-31 23:59']);
  });

  it('stops at both ends of the day and comes back by the steps it went', () => {
    expect(walk(at('2026-12-31', '23:50'), 'ddu')).toEqual(['2026-12-31 23:59', '2026-12-31 23:59', '2026-12-31 23:50']);
    expect(walk(at('2026-12-31', '00:10'), 'uud')).toEqual(['2026-12-31 00:00', '2026-12-31 00:00', '2026-12-31 00:10']);
  });

  it('steps over the hour the clocks skip, both ways', () => {
    const days = week('2026-03-08');
    expect(walk(at('2026-03-08', '01:45'), 'ddu', { days })).toEqual(['2026-03-08 03:00', '2026-03-08 03:15', '2026-03-08 03:00']);
    expect(walk(at('2026-03-08', '03:00'), 'u', { days })).toEqual(['2026-03-08 01:45']);
  });

  it('starts from the time shown when a day change lands in the skipped hour, and keeps the wanted time on the next day', () => {
    const days = ['2026-03-07', '2026-03-08', '2026-03-09'];
    expect(walk(at('2026-03-07', '02:30'), 'rr', { days })).toEqual(['2026-03-08 02:30', '2026-03-09 02:30']);
    expect(walk(at('2026-03-07', '02:30'), 'rd', { days }).at(-1)).toBe('2026-03-08 03:45');
    expect(walk(at('2026-03-07', '02:30'), 'ru', { days }).at(-1)).toBe('2026-03-08 03:15');
  });

  it('never loops where the clocks skip midnight itself', () => {
    expect(walk(at('2026-09-06', '01:00'), 'ud', { days: ['2026-09-06'], tz: 'America/Santiago' })).toEqual(['2026-09-06 01:00', '2026-09-06 01:15']);
  });
});

describe('carryStep by whole days', () => {
  const days = dateRange('2026-11-29', '2027-01-02');
  it('moves by a day across and a week up and down', () => {
    expect(walk(at('2026-12-24', '23:59'), 'drul', { days, by: 'day' })).toEqual(['2026-12-31 23:59', '2027-01-01 23:59', '2026-12-25 23:59', '2026-12-24 23:59']);
  });

  it('stays in the month grid', () => {
    expect(walk(at('2027-01-02', '09:00'), 'rd', { days, by: 'day' })).toEqual(['2027-01-02 09:00', '2027-01-02 09:00']);
    expect(walk(at('2026-11-29', '09:00'), 'lu', { days, by: 'day' })).toEqual(['2026-11-29 09:00', '2026-11-29 09:00']);
  });
});

describe('where a carried item lands', () => {
  const place = (item: CalendarItem, days: string[], view: 'hours' | 'month', to: (from: Spot) => Spot) => {
    const held = pickUp(item, days, view, NY);
    if ('stuck' in held) throw new Error(held.stuck);
    return carriedTo(item, { ...held, at: to(held.from) }, NY);
  };
  const wall = (d: Date) => Object.values(utcToZoned(d, NY)).slice(0, 2).join(' ');

  it('saves the wall time on the new day across both clock changes', () => {
    const march = place(event('2026-03-07', '15:00', 60), week('2026-03-01'), 'hours', (f) => ({ ...f, minute: f.minute + 15 }));
    expect(march).toEqual({ start: new Date('2026-03-07T20:15:00Z') });
    expect(place(event('2026-03-10', '15:00', 60), week('2026-03-08'), 'hours', (f) => ({ ...f, date: '2026-03-08' })).start.toISOString()).toBe('2026-03-08T19:00:00.000Z');
    expect(place(work('assignment', '2026-11-03', '23:59'), week('2026-11-01'), 'hours', (f) => ({ ...f, date: '2026-11-01' })).start.toISOString()).toBe('2026-11-02T04:59:00.000Z');
  });

  it('carries 11:59pm work over the new year in the month', () => {
    expect(place(work('assignment', '2026-12-31', '23:59'), dateRange('2026-11-29', '2027-01-02'), 'month', (f) => ({ ...f, date: '2027-01-01' })).start.toISOString()).toBe('2027-01-02T04:59:00.000Z');
  });

  it('keeps when a trip of several days ends, and moves it by days when it started before the days shown', () => {
    const trip = event('2026-03-04', '09:00', 2 * 1440 + 480);
    const moved = place(trip, week('2026-03-01'), 'hours', (f) => ({ ...f, date: '2026-03-06' }));
    expect(wall(moved.start)).toBe('2026-03-06 09:00');
    expect(wall(landed(trip, moved, NY).endsAt!)).toBe('2026-03-08 17:00');
    const early = event('2026-12-24', '09:00', 5 * 1440);
    expect(wall(place(early, week('2026-12-27'), 'hours', (f) => ({ ...f, date: addDays(f.date, 2) })).start)).toBe('2026-12-26 09:00');
  });

  it('draws an exam cut off at midnight at its full length once it moves up', () => {
    const exam = work('exam', '2026-12-31', '23:59', 120);
    expect(landed(exam, { start: zonedToUtc('2026-12-31', '20:00', NY) }, NY).endsAt).toEqual(zonedToUtc('2026-12-31', '22:00', NY));
    expect(landed(work('exam', '2026-12-31', '23:59'), { start: zonedToUtc('2026-12-31', '20:00', NY) }, NY).endsAt).toEqual(zonedToUtc('2026-12-31', '21:00', NY));
    expect(landed(work('quiz', '2026-12-31', '23:59'), { start: zonedToUtc('2026-12-31', '20:00', NY) }, NY).endsAt).toBeNull();
  });
});

describe('pickUp', () => {
  it('says why weekly things stay put', () => {
    expect(pickUp(event('2026-12-29', '15:00', 60, { repeat: 'weekly', weekdays: [2] }), week('2026-12-27'), 'hours', NY)).toEqual({ stuck: 'Trip repeats every week. To move it, open it and choose Edit.' });
  });

  it('says where to go when an overnight event started before the days shown', () => {
    const late = event('2026-12-26', '23:00', 180);
    expect(pickUp(late, week('2026-12-27'), 'hours', NY)).toEqual({ stuck: 'Trip starts on Sat, Dec 26. Go to that day to move it.' });
    expect(pickUp(late, dateRange('2026-12-27', '2027-02-06'), 'month', NY)).toMatchObject({ by: 'day', from: { date: '2026-12-27' } });
  });
});
