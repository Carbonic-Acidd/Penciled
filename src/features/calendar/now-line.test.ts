import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../../../shared/time';
import { nowLineIndex } from './now-line';

const on = (date: string) => (time: string) => ({ startsAt: zonedToUtc(date, time, 'America/New_York') });
const at = on('2026-03-10');
const now = (time: string) => at(time).startsAt;
const day = [at('10:30'), at('11:45'), at('23:59')];

describe('nowLineIndex', () => {
  it('sits above everything before the first start', () => {
    expect(nowLineIndex(day, now('10:05'))).toBe(0);
  });

  it('moves past an item the moment it starts', () => {
    expect(nowLineIndex(day, new Date(now('10:30').getTime() - 1))).toBe(0);
    expect(nowLineIndex(day, now('10:30'))).toBe(1);
  });

  it('passes every overlapping item that has started', () => {
    expect(nowLineIndex([at('10:30'), at('11:00'), at('11:15'), at('11:45')], now('11:20'))).toBe(3);
  });

  it('stays at the bottom once everything has started', () => {
    expect(nowLineIndex(day, now('23:59'))).toBe(3);
  });

  it('needs at least two items', () => {
    expect(nowLineIndex([], now('09:00'))).toBeNull();
    expect(nowLineIndex([at('10:30')], now('09:00'))).toBeNull();
    expect(nowLineIndex([at('10:30'), at('11:45')], now('09:00'))).toBe(0);
  });

  it('stays below what began before today', () => {
    expect(nowLineIndex([on('2026-03-08')('14:00'), on('2026-03-09')('22:00'), at('10:30')], now('00:30'))).toBe(2);
  });
});
