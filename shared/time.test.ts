import { afterEach, describe, expect, it, vi } from 'vitest';
import { addDays, daysBetween, formatInstant, MAX_FORMATTERS, todayIn, utcToZoned, weekdayOf, zonedToUtc } from './time.js';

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

  it('keeps the first years of the calendar, which a half-typed year passes through', () => {
    for (const date of ['0002-01-09', '0020-07-09', '0099-12-31', '0202-01-09']) {
      const at = zonedToUtc(date, '23:59', NY);
      expect(at.getUTCFullYear()).toBeLessThan(203);
      expect(utcToZoned(at, NY)).toMatchObject({ date, time: '23:59' });
    }
    expect(zonedToUtc('0027-01-09', '12:00', 'UTC').toISOString()).toBe('0027-01-09T12:00:00.000Z');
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

describe('New York around the 2027 daylight-saving changes', () => {
  it('local midnight on both change days', () => {
    expect(zonedToUtc('2027-03-14', '00:00', NY).toISOString()).toBe('2027-03-14T05:00:00.000Z');
    expect(zonedToUtc('2027-11-07', '00:00', NY).toISOString()).toBe('2027-11-07T04:00:00.000Z');
    expect(zonedToUtc('2027-03-15', '00:00', NY).toISOString()).toBe('2027-03-15T04:00:00.000Z');
    expect(zonedToUtc('2027-11-08', '00:00', NY).toISOString()).toBe('2027-11-08T05:00:00.000Z');
    expect(utcToZoned(new Date('2027-03-14T05:00:00Z'), NY)).toEqual({ date: '2027-03-14', time: '00:00', weekday: 0 });
    expect(utcToZoned(new Date('2027-11-07T04:00:00Z'), NY)).toEqual({ date: '2027-11-07', time: '00:00', weekday: 0 });
  });

  it('11:59pm stays on its own day', () => {
    const cases = [
      ['2027-01-15', '2027-01-16T04:59:00.000Z'],
      ['2027-03-13', '2027-03-14T04:59:00.000Z'],
      ['2027-03-14', '2027-03-15T03:59:00.000Z'],
      ['2027-11-06', '2027-11-07T03:59:00.000Z'],
      ['2027-11-07', '2027-11-08T04:59:00.000Z'],
    ];
    for (const [date, utc] of cases) {
      expect(zonedToUtc(date, '23:59', NY).toISOString()).toBe(utc);
      expect(utcToZoned(new Date(utc), NY)).toMatchObject({ date, time: '23:59' });
      expect(todayIn(NY, new Date(utc))).toBe(date);
    }
    expect(todayIn(NY, new Date('2027-03-15T04:00:00Z'))).toBe('2027-03-15');
  });

  it('02:30 on 2027-03-14 does not exist and resolves to 03:30 EDT', () => {
    const at = zonedToUtc('2027-03-14', '02:30', NY);
    expect(at.toISOString()).toBe('2027-03-14T07:30:00.000Z');
    expect(utcToZoned(at, NY)).toEqual({ date: '2027-03-14', time: '03:30', weekday: 0 });
    expect(zonedToUtc('2027-03-14', '01:59', NY).toISOString()).toBe('2027-03-14T06:59:00.000Z');
    expect(zonedToUtc('2027-03-14', '03:00', NY).toISOString()).toBe('2027-03-14T07:00:00.000Z');
  });

  it('01:30 on 2027-11-07 happens twice and resolves to the first (EDT)', () => {
    expect(zonedToUtc('2027-11-07', '01:30', NY).toISOString()).toBe('2027-11-07T05:30:00.000Z');
    expect(utcToZoned(new Date('2027-11-07T05:30:00Z'), NY).time).toBe('01:30');
    expect(utcToZoned(new Date('2027-11-07T06:30:00Z'), NY).time).toBe('01:30');
    expect(zonedToUtc('2027-11-07', '02:00', NY).toISOString()).toBe('2027-11-07T07:00:00.000Z');
  });
});

describe('zones east of UTC', () => {
  const BERLIN = 'Europe/Berlin';

  it('resolves a skipped spring-forward time to the later side', () => {
    expect(zonedToUtc('2027-03-28', '02:30', BERLIN).toISOString()).toBe('2027-03-28T01:30:00.000Z');
  });

  it('resolves a repeated fall-back time to the first occurrence', () => {
    expect(zonedToUtc('2027-10-31', '02:30', BERLIN).toISOString()).toBe('2027-10-31T00:30:00.000Z');
  });
});

describe('reusing formatters', () => {
  afterEach(() => vi.restoreAllMocks());

  it('builds one formatter per zone and option set', () => {
    const built = vi.spyOn(Intl, 'DateTimeFormat');
    const at = Date.parse('2026-12-01T17:00:00Z');
    for (let day = 0; day < 100; day++) {
      for (const timeZone of ['America/Boise', 'America/Juneau']) {
        formatInstant(new Date(at + day * 86_400_000), { timeZone, month: 'long' });
        formatInstant(new Date(at + day * 86_400_000), { timeZone, weekday: 'long' });
      }
    }
    expect(built).toHaveBeenCalledTimes(4);
  });

  it('starts over once it holds the most formatters, and still answers right', () => {
    const december = () => formatInstant(new Date('2026-12-16T12:00:00Z'), { timeZone: 'UTC', month: 'long' });
    expect(december()).toBe('December');
    for (const timeZone of Intl.supportedValuesOf('timeZone').slice(0, MAX_FORMATTERS)) formatInstant(new Date(0), { timeZone, day: 'numeric' });
    const built = vi.spyOn(Intl, 'DateTimeFormat');
    expect(december()).toBe('December');
    expect(built).toHaveBeenCalledTimes(1);
  });
});
