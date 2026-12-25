import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../../../shared/time';
import { nextUp } from './next-up';

const NY = 'America/New_York';
const DAY = '2026-03-10';
const on = (date: string) => (time: string) => zonedToUtc(date, time, NY);
const at = on(DAY);
const starts = (title: string, startsAt: Date, more: { isMarker?: boolean; isCompleted?: boolean } = {}) => ({ title, startsAt, isMarker: false, isCompleted: false, ...more });

const math = starts('MATH 2331', at('10:30'));
const cs = starts('CS 3500', at('11:45'));
const homework = starts('HW 5', at('23:59'), { isMarker: true });
const day = [math, cs, homework];

describe('nextUp', () => {
  it('sits above everything before the first start', () => {
    expect(nextUp(day, at('10:05'))).toEqual({ index: 0, name: null, wait: 'in 25 min' });
  });

  it('sits between what started and what starts next, whether or not the last one is over', () => {
    expect(nextUp(day, at('10:35'))).toEqual({ index: 1, name: null, wait: 'in 1 hr 10 min' });
    expect(nextUp(day, at('11:40'))).toEqual({ index: 1, name: null, wait: 'in 5 min' });
  });

  it('moves past an item the moment it starts', () => {
    expect(nextUp(day, new Date(at('10:30').getTime() - 1))).toMatchObject({ index: 0, wait: 'in 1 min' });
    expect(nextUp(day, at('10:30'))).toMatchObject({ index: 1 });
  });

  it('agrees with the minutes a clock shows, seconds and all', () => {
    expect(nextUp(day, new Date(at('10:05').getTime() + 40_000))).toMatchObject({ wait: 'in 25 min' });
  });

  it('passes every overlapping item that has started', () => {
    const overlapping = [math, starts('Advising', at('11:00')), starts('Lunch', at('11:15')), cs];
    expect(nextUp(overlapping, at('11:20'))).toMatchObject({ index: 3, wait: 'in 25 min' });
  });

  it('counts to a due time as due, in whole hours when it lands on one', () => {
    expect(nextUp(day, at('20:59'))).toEqual({ index: 2, name: null, wait: 'due in 3 hr' });
  });

  it('is gone once everything has started, and on an empty day', () => {
    expect(nextUp(day, at('23:59'))).toBeNull();
    expect(nextUp([], at('09:00'))).toBeNull();
  });

  it('counts past done items, naming what it counts to when the row below is done', () => {
    const skipped = [math, { ...cs, isCompleted: true }, homework];
    expect(nextUp(skipped, at('11:00'))).toEqual({ index: 1, name: 'HW 5', wait: 'due in 12 hr 59 min' });
    expect(nextUp([{ ...math, isCompleted: true }, cs], at('11:00'))).toEqual({ index: 1, name: null, wait: 'in 45 min' });
    expect(nextUp([math, { ...cs, isCompleted: true }], at('11:00'))).toBeNull();
  });

  it('stays below a span of days and an overnight event that began before today', () => {
    const carried = [starts('Weekend trip', on('2026-03-08')('14:00')), starts('Night shift', on('2026-03-09')('22:00')), math];
    expect(nextUp(carried, at('00:30'))).toEqual({ index: 2, name: null, wait: 'in 10 hr' });
    expect(nextUp(carried.slice(0, 2), at('00:30'))).toBeNull();
  });

  it('counts real minutes across a daylight-saving change', () => {
    const spring = on('2026-03-08');
    const fall = on('2026-11-01');
    expect(nextUp([starts('Run', spring('09:00'))], spring('01:00'))).toMatchObject({ wait: 'in 7 hr' });
    expect(nextUp([starts('Run', fall('09:00'))], fall('00:00'))).toMatchObject({ wait: 'in 10 hr' });
  });
});
