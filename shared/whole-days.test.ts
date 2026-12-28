import { describe, expect, it } from 'vitest';
import { eventOccurrences } from './recurrence.js';
import { utcToZoned, wholeDays, zonedToUtc } from './time.js';

const NY = 'America/New_York';
const at = (date: string, time: string, tz = NY) => zonedToUtc(date, time, tz);

describe('wholeDays', () => {
  it.each([
    ['one day', '2027-01-08', '2027-01-09', { from: '2027-01-08', to: '2027-01-08' }],
    ['a school week', '2027-01-04', '2027-01-09', { from: '2027-01-04', to: '2027-01-08' }],
    ['the 23-hour day', '2027-03-14', '2027-03-15', { from: '2027-03-14', to: '2027-03-14' }],
    ['the 25-hour day', '2027-11-07', '2027-11-08', { from: '2027-11-07', to: '2027-11-07' }],
  ])('reads midnight to midnight as %s', (_, start, end, days) => {
    expect(wholeDays(at(start, '00:00'), at(end, '00:00'), NY)).toEqual(days);
  });

  it('is null when either end has a clock time, or there is no end', () => {
    expect(wholeDays(at('2027-01-04', '09:00'), at('2027-01-06', '09:00'), NY)).toBeNull();
    expect(wholeDays(at('2027-01-04', '00:00'), at('2027-01-04', '23:59'), NY)).toBeNull();
    expect(wholeDays(at('2027-01-04', '00:00'), at('2027-01-04', '00:00'), NY)).toBeNull();
    expect(wholeDays(at('2027-01-04', '00:00'), null, NY)).toBeNull();
  });

  it('counts the first minute of a day that skips midnight', () => {
    const tz = 'Africa/Cairo';
    expect(wholeDays(at('2027-04-30', '00:00', tz), at('2027-05-01', '00:00', tz), tz)).toEqual({ from: '2027-04-30', to: '2027-04-30' });
  });
});

describe('a weekly all-day event', () => {
  it('stays on its own day when the clocks change', () => {
    const event = { id: 'e', starts_at: at('2027-03-07', '00:00').toISOString(), duration_minutes: 1440, repeat: 'weekly', weekdays: [0], repeat_until: null, timezone: NY };
    const found = eventOccurrences(event, '2027-03-07', '2027-03-21', NY);
    expect(found.map((o) => [o.date, utcToZoned(o.endsAt, NY).date, utcToZoned(o.endsAt, NY).time])).toEqual([
      ['2027-03-07', '2027-03-08', '00:00'], ['2027-03-14', '2027-03-15', '00:00'], ['2027-03-21', '2027-03-22', '00:00'],
    ]);
  });

  it('keeps its days whole when it was first set on a day that skips midnight', () => {
    const tz = 'America/Santiago';
    const event = { id: 'e', starts_at: at('2027-09-05', '00:00', tz).toISOString(), duration_minutes: 1380, repeat: 'weekly', weekdays: [0], repeat_until: null, timezone: tz };
    const found = eventOccurrences(event, '2027-09-05', '2027-09-12', tz);
    expect(found.map((o) => wholeDays(o.startsAt, o.endsAt, tz))).toEqual([{ from: '2027-09-05', to: '2027-09-05' }, { from: '2027-09-12', to: '2027-09-12' }]);
  });
});
