import { describe, expect, it } from 'vitest';
import { planSessions, type Block } from './study-plan.js';
import { utcToZoned, zonedToUtc } from './time.js';

const NY = 'America/New_York';
const at = (date: string, time: string, tz = NY) => zonedToUtc(date, time, tz);
const block = (date: string, from: string, to: string, tz = NY): Block => ({ startsAt: at(date, from, tz), endsAt: at(date, to, tz) });
const local = (sessions: Block[], tz = NY) => sessions.map((s) => `${utcToZoned(s.startsAt, tz).date} ${utcToZoned(s.startsAt, tz).time}-${utcToZoned(s.endsAt, tz).time}`);
const lengths = (sessions: Block[]) => sessions.map((s) => (s.endsAt.getTime() - s.startsAt.getTime()) / 60_000);
const plan = (o: { now?: Date; due: Date; minutes: number; busy?: Block[]; tz?: string }) =>
  planSessions({ now: at('2027-03-01', '08:00'), busy: [], tz: NY, ...o });

describe('planSessions', () => {
  it('splits hours into sessions of 60 to 90 minutes', () => {
    const due = at('2027-03-20', '23:59');
    const split = (minutes: number) => lengths(plan({ due, minutes }).sessions).sort((a, b) => a - b);
    expect(split(30)).toEqual([30]);
    expect(split(60)).toEqual([60]);
    expect(split(120)).toEqual([60, 60]);
    expect(split(150)).toEqual([60, 90]);
    expect(split(360)).toEqual([90, 90, 90, 90]);
    expect(split(1200)).toHaveLength(14);
  });

  it('spreads one a day from today to the last day, in the afternoon', () => {
    const { sessions, missing } = plan({ due: at('2027-03-07', '23:59'), minutes: 360 });
    expect(missing).toBe(0);
    expect(local(sessions)).toEqual(['2027-03-01 15:00-16:30', '2027-03-03 15:00-16:30', '2027-03-05 15:00-16:30', '2027-03-07 15:00-16:30']);
  });

  it('adds a second on a day only once every day has one', () => {
    const { sessions } = plan({ due: at('2027-03-02', '23:59'), minutes: 270 });
    expect(local(sessions).map((s) => s.slice(0, 10))).toEqual(['2027-03-01', '2027-03-01', '2027-03-02']);
  });

  it('plans today when it is due today, never before 30 minutes from now', () => {
    const { sessions, missing } = plan({ now: at('2027-03-01', '15:10'), due: at('2027-03-01', '23:59'), minutes: 120 });
    expect(missing).toBe(0);
    expect(local(sessions)).toEqual(['2027-03-01 16:00-17:00', '2027-03-01 17:30-18:30']);
  });

  it('fits nothing when it is due in under an hour', () => {
    expect(plan({ now: at('2027-03-01', '15:00'), due: at('2027-03-01', '15:45'), minutes: 120 })).toEqual({ sessions: [], missing: 120 });
  });

  it('stays between 9am and 10pm when due at 11:59pm', () => {
    const { sessions, missing } = plan({ now: at('2027-03-01', '20:00'), due: at('2027-03-01', '23:59'), minutes: 240 });
    expect(local(sessions)).toEqual(['2027-03-01 20:30-22:00']);
    expect(missing).toBe(150);
  });

  it('never ends after it is due', () => {
    const { sessions, missing } = plan({ due: at('2027-03-01', '10:00'), minutes: 120 });
    expect(local(sessions)).toEqual(['2027-03-01 09:00-10:00']);
    expect(missing).toBe(60);
  });

  it('keeps 15 minutes clear either side of busy time', () => {
    const busy = [block('2027-03-01', '09:00', '15:00'), block('2027-03-01', '16:30', '22:00')];
    expect(plan({ due: at('2027-03-01', '23:59'), minutes: 60, busy }).sessions).toEqual([]);
    const roomier = [block('2027-03-01', '09:00', '14:45'), block('2027-03-01', '16:15', '22:00')];
    expect(local(plan({ due: at('2027-03-01', '23:59'), minutes: 60, busy: roomier }).sessions)).toEqual(['2027-03-01 15:00-16:00']);
  });

  it('handles overlapping busy blocks', () => {
    const busy = [block('2027-03-01', '09:00', '14:00'), block('2027-03-01', '10:00', '18:00'), block('2027-03-01', '12:00', '13:00')];
    expect(local(plan({ due: at('2027-03-01', '23:59'), minutes: 90, busy }).sessions)).toEqual(['2027-03-01 18:30-20:00']);
  });

  it('shortens a session that only fits shorter and places the rest elsewhere', () => {
    const busy = [block('2027-03-01', '09:00', '20:45')];
    const { sessions, missing } = plan({ due: at('2027-03-01', '23:59'), minutes: 90, busy });
    expect(local(sessions)).toEqual(['2027-03-01 21:00-22:00']);
    expect(missing).toBe(30);
  });

  it('puts a leftover half hour on an empty day, not on one already used', () => {
    const { sessions, missing } = plan({ due: at('2027-03-07', '23:59'), minutes: 360, busy: [block('2027-03-03', '09:00', '20:45')] });
    expect(missing).toBe(0);
    expect(local(sessions).map((s) => s.slice(0, 10))).toEqual(['2027-03-01', '2027-03-02', '2027-03-03', '2027-03-05', '2027-03-07']);
  });

  it('says how much is missing when every day is full', () => {
    const busy = [block('2027-03-01', '08:00', '23:00'), block('2027-03-02', '08:00', '23:00')];
    expect(plan({ due: at('2027-03-02', '23:59'), minutes: 360, busy })).toEqual({ sessions: [], missing: 360 });
  });

  it('is not blocked by all-day and multi-day events', () => {
    const busy = [{ startsAt: at('2027-03-01', '00:00'), endsAt: at('2027-03-02', '00:00') }, { startsAt: at('2027-02-27', '18:00'), endsAt: at('2027-03-03', '12:00') }];
    expect(plan({ due: at('2027-03-01', '23:59'), minutes: 60, busy }).missing).toBe(0);
  });

  it('keeps local clock times across the daylight-saving change', () => {
    const { sessions } = plan({ now: at('2027-03-13', '08:00'), due: at('2027-03-15', '23:59'), minutes: 270 });
    expect(local(sessions)).toEqual(['2027-03-13 15:00-16:30', '2027-03-14 15:00-16:30', '2027-03-15 15:00-16:30']);
    expect(sessions.map((s) => s.startsAt.toISOString().slice(11, 16))).toEqual(['20:00', '19:00', '19:00']);
  });

  it('uses the timezone it is given', () => {
    const tz = 'Asia/Kolkata';
    const { sessions } = plan({ now: at('2027-03-01', '08:00', tz), due: at('2027-03-01', '23:59', tz), minutes: 60, tz });
    expect(local(sessions, tz)).toEqual(['2027-03-01 15:00-16:00']);
  });

  it('plans no earlier than 28 days before it is due', () => {
    const { sessions } = plan({ due: at('2027-05-30', '23:59'), minutes: 120 });
    expect(local(sessions).map((s) => s.slice(0, 10))).toEqual(['2027-05-02', '2027-05-30']);
  });
});
