import { describe, expect, it } from 'vitest';
import { addDays, daysBetween, utcToZoned, weekdayOf, zonedToUtc } from './time.js';

const NY = 'America/New_York';

describe('zonedToUtc / utcToZoned', () => {
  it('converts winter and summer wall times with the right offset', () => {
    expect(zonedToUtc('2026-01-15', '14:00', NY).toISOString()).toBe('2026-01-15T19:00:00.000Z');
    expect(zonedToUtc('2026-07-15', '14:00', NY).toISOString()).toBe('2026-07-15T18:00:00.000Z');
  });

  it('handles the days of the 2026 DST changes', () => {
    expect(zonedToUtc('2026-03-08', '14:00', NY).toISOString()).toBe('2026-03-08T18:00:00.000Z');
    expect(zonedToUtc('2026-03-07', '14:00', NY).toISOString()).toBe('2026-03-07T19:00:00.000Z');
    expect(zonedToUtc('2026-11-01', '14:00', NY).toISOString()).toBe('2026-11-01T19:00:00.000Z');
    expect(zonedToUtc('2026-10-31', '14:00', NY).toISOString()).toBe('2026-10-31T18:00:00.000Z');
  });

  it('resolves a skipped spring-forward time to the later side', () => {
    expect(zonedToUtc('2026-03-08', '02:30', NY).toISOString()).toBe('2026-03-08T07:30:00.000Z'); // 03:30 EDT
  });

  it('resolves a repeated fall-back time to the first occurrence', () => {
    expect(zonedToUtc('2026-11-01', '01:30', NY).toISOString()).toBe('2026-11-01T05:30:00.000Z'); // 01:30 EDT
  });

  it('round-trips', () => {
    expect(utcToZoned(new Date('2026-03-09T18:00:00Z'), NY)).toEqual({ date: '2026-03-09', time: '14:00', weekday: 1 });
    expect(utcToZoned(new Date('2026-01-01T03:00:00Z'), NY).date).toBe('2025-12-31');
  });
});

describe('date helpers', () => {
  it('adds days across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-03-07', '2026-03-09')).toBe(2);
    expect(weekdayOf('2026-12-15')).toBe(2);
  });
});
