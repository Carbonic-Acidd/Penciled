import { describe, expect, it } from 'vitest';
import { emptyDayTimes } from './empty-day-times';

const today = '2026-12-27';

describe('emptyDayTimes', () => {
  it.each([
    ['09:00', '10:00', '11:00'],
    ['14:35', '15:00', '16:00'],
    ['00:00', '01:00', '02:00'],
    ['22:15', '23:00', '23:59'],
    ['23:40', '23:00', '23:59'],
  ])('at %s today starts at %s and ends at %s', (now, start, end) => {
    expect(emptyDayTimes(today, today, now)).toEqual({ start, end });
  });

  it.each(['2026-12-20', '2027-01-04'])('starts at noon on %s, whatever the time is', (date) => {
    expect(emptyDayTimes(date, today, '23:40')).toEqual({ start: '12:00', end: '13:00' });
  });
});
