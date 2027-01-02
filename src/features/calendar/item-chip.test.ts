import { describe, expect, it } from 'vitest';
import type { CalendarItem } from './build-items';
import { timeOnDay } from './item-chip';

const NY = 'America/New_York';
const from = (startsAt: string, endsAt: string, date: string) => ({ startsAt: new Date(startsAt), endsAt: new Date(endsAt), date }) as CalendarItem;

describe('the time an item shows on a day', () => {
  const party = from('2027-01-16T04:00:00Z', '2027-01-16T06:00:00Z', '2027-01-15');
  const trip = from('2027-01-15T19:00:00Z', '2027-01-17T19:00:00Z', '2027-01-15');
  it('is its start on the day it starts', () => {
    expect(timeOnDay(party, '2027-01-15', NY)).toBe('11pm');
    expect(timeOnDay(trip, '2027-01-15', NY)).toBe('2pm');
  });
  it('is midnight after an overnight event crosses into the next day', () => expect(timeOnDay(party, '2027-01-16', NY)).toBe('12am'));
  it('is all day on the later days of a trip', () => expect(timeOnDay(trip, '2027-01-16', NY)).toBe('all day'));
});
