import { afterEach, describe, expect, it, vi } from 'vitest';
import { formatDate, formatDateTime, formatStretch, formatTime, keepLength, timeAgo } from './format';

describe('time formatting', () => {
  it('reads like 2pm / 11:45am, matching class times', () => {
    expect(formatTime(new Date('2026-12-16T19:00:00Z'), 'America/New_York')).toBe('2pm');
    expect(formatTime(new Date('2026-12-16T16:45:00Z'), 'America/New_York')).toBe('11:45am');
    expect(formatDateTime(new Date('2026-12-17T04:59:00Z'), 'America/New_York')).toBe('Wed, Dec 16, 11:59pm');
  });

describe('keepLength', () => {
  it('moves the end with the start', () => {
    expect(keepLength('20:00', '21:30', '19:00')).toBe('20:30');
    expect(keepLength('12:00', '13:00', '07:15')).toBe('08:15');
  });
  it('stops at the end of the day and leaves a broken range alone', () => {
    expect(keepLength('20:00', '22:00', '23:00')).toBe('23:59');
    expect(keepLength('14:00', '13:00', '09:00')).toBe('13:00');
  });
  it('leaves the end alone while a time is cleared', () => {
    expect(keepLength('', '13:00', '09:00')).toBe('13:00');
    expect(keepLength('12:00', '', '09:00')).toBe('');
    expect(keepLength('12:00', '13:00', '')).toBe('13:00');
  });
});
});

describe('timeAgo', () => {
  const now = new Date('2026-12-18T15:00:00Z').getTime();
  it('says how long ago, then falls back to a short date', () => {
    expect(timeAgo('2026-12-18T14:59:40Z', now)).toBe('just now');
    expect(timeAgo('2026-12-18T14:55:00Z', now)).toBe('5 min ago');
    expect(timeAgo('2026-12-18T12:00:00Z', now)).toBe('3 hr ago');
    expect(timeAgo('2026-12-14T12:00:00Z', now)).toBe('Dec 14');
  });
});

describe('formatting many dates', () => {
  afterEach(() => vi.restoreAllMocks());
  const days = Array.from({ length: 28 }, (_, n) => `2026-02-${String(n + 1).padStart(2, '0')}`);

  it('builds one formatter for a month of days and one for its times', () => {
    const built = vi.spyOn(Intl, 'DateTimeFormat');
    for (const day of days) {
      formatDate(day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      formatTime(new Date(`${day}T17:30:00Z`), 'America/Phoenix');
      formatDateTime(new Date(`${day}T17:30:00Z`), 'America/Phoenix');
    }
    expect(built).toHaveBeenCalledTimes(3);
  });

  it('still says a half-typed date is invalid instead of throwing', () => {
    expect(formatDate('')).toBe('Invalid Date');
    expect(formatDateTime(new Date(NaN), 'America/New_York')).toBe('Invalid Date');
  });
});

describe('formatStretch', () => {
  const tz = 'America/New_York';
  it('names whole days without their midnights', () => {
    expect(formatStretch(new Date('2027-01-04T05:00:00Z'), new Date('2027-01-09T05:00:00Z'), tz)).toBe('Mon, Jan 4 – Fri, Jan 8, all day');
    expect(formatStretch(new Date('2027-03-14T05:00:00Z'), new Date('2027-03-15T04:00:00Z'), tz)).toBe('Sun, Mar 14, all day');
  });
  it('keeps the clock times of a long timed event', () => {
    expect(formatStretch(new Date('2027-01-04T14:00:00Z'), new Date('2027-01-06T22:00:00Z'), tz)).toBe('Mon, Jan 4, 9am – Wed, Jan 6, 5pm');
  });
});
