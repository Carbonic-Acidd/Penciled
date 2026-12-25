import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../../../shared/time';
import { nowAt, nowOnBars } from './now';

const tz = 'America/New_York';
const at = (time: string, date = '2026-03-10') => zonedToUtc(date, time, tz);
const item = (key: string, startsAt: Date, endsAt: Date | null) => ({ key, startsAt, endsAt });
const study = item('study', at('11:00'), at('12:30'));
const lecture = item('lecture', at('13:35'), at('15:15'));
const due = item('due', at('23:59'), null);
const day = [study, lecture, due];
const allDay = item('trip', at('00:00'), at('00:00', '2026-03-12'));

describe('nowAt', () => {
  it('finds the gap before, between and after items', () => {
    expect(nowAt(day, at('08:20'), tz)).toEqual({ running: [], gap: 0 });
    expect(nowAt(day, at('13:00'), tz)).toEqual({ running: [], gap: 1 });
    expect(nowAt(day, at('21:40'), tz)).toEqual({ running: [], gap: 2 });
    expect(nowAt([study], at('21:40'), tz)).toEqual({ running: [], gap: 1 });
  });

  it('runs an item from its start until just before its end', () => {
    expect(nowAt(day, at('11:00'), tz)).toEqual({ running: ['study'], gap: null });
    expect(nowAt(day, new Date(at('12:30').getTime() - 1), tz)).toEqual({ running: ['study'], gap: null });
    expect(nowAt(day, at('12:30'), tz)).toEqual({ running: [], gap: 1 });
  });

  it('runs every overlapping item', () => {
    expect(nowAt([study, item('call', at('12:00'), at('13:00'))], at('12:10'), tz)?.running).toEqual(['study', 'call']);
  });

  it('treats a due item as a moment, never as running', () => {
    expect(nowAt(day, at('23:59'), tz)).toEqual({ running: [], gap: 3 });
  });

  it('runs an item that began yesterday', () => {
    expect(nowAt([item('night', at('22:00', '2026-03-09'), at('02:00')), study], at('01:00'), tz)?.running).toEqual(['night']);
  });

  it('never runs an all-day item, and stays below it', () => {
    expect(nowAt([allDay, study], at('09:00'), tz)).toEqual({ running: [], gap: 1 });
  });

  it('stays above a trip that starts later today', () => {
    const trip = item('trip', at('14:00'), at('14:00', '2026-03-12'));
    expect(nowAt([study, trip], at('13:00'), tz)).toEqual({ running: [], gap: 1 });
    expect(nowAt([study, trip], at('14:30'), tz)).toEqual({ running: [], gap: 2 });
    expect(nowOnBars([study, trip], at('13:00'), tz)).toEqual({ key: 'trip', edge: 'above' });
  });

  it('is nowhere on a day with nothing timed', () => {
    expect(nowAt([], at('09:00'), tz)).toBeNull();
    expect(nowAt([allDay], at('09:00'), tz)).toBeNull();
  });
});

describe('nowOnBars', () => {
  it('points at the running bar, the latest started when they overlap', () => {
    expect(nowOnBars([study, lecture], at('14:10'), tz)).toEqual({ key: 'lecture', edge: 'on' });
    expect(nowOnBars([study, item('call', at('12:00'), at('13:00'))], at('12:10'), tz)).toEqual({ key: 'call', edge: 'on' });
  });

  it('points above the next bar, or below the last one', () => {
    expect(nowOnBars([study, lecture], at('08:20'), tz)).toEqual({ key: 'study', edge: 'above' });
    expect(nowOnBars([study, lecture], at('13:00'), tz)).toEqual({ key: 'lecture', edge: 'above' });
    expect(nowOnBars([study, lecture], at('21:40'), tz)).toEqual({ key: 'lecture', edge: 'below' });
  });

  it('points at nothing without a timed bar', () => {
    expect(nowOnBars([], at('09:00'), tz)).toBeNull();
    expect(nowOnBars([allDay], at('09:00'), tz)).toBeNull();
  });
});
