import { describe, expect, it } from 'vitest';
import { dayLabel, nextMeeting, ownRoom, splitName, telHref } from './class-info';

describe('splitName', () => {
  it('splits a course code off the front', () => {
    expect(splitName('CS 3500 Object-Oriented Design')).toEqual({ code: 'CS 3500', title: 'Object-Oriented Design' });
    expect(splitName('ENGW1111: First-Year Writing')).toEqual({ code: 'ENGW1111', title: 'First-Year Writing' });
  });

  it('keeps names without a code (or with only a code) whole', () => {
    expect(splitName('Biology 101')).toEqual({ code: null, title: 'Biology 101' });
    expect(splitName('PHYS 1151')).toEqual({ code: null, title: 'PHYS 1151' });
  });
});

describe('nextMeeting', () => {
  // 2027-02-16 is a Tuesday.
  const cls = {
    start_date: '2027-01-12', end_date: '2027-04-24', location: 'Richards 300',
    class_patterns: [
      { kind: 'meeting', weekdays: [1, 4], start_time: '11:45:00', location: null },
      { kind: 'meeting', weekdays: [2], start_time: '16:35:00', location: 'Dana 200' },
      { kind: 'office_hours', weekdays: [2], start_time: '09:00:00', location: 'WVH 308' },
    ],
  };

  it('finds a later meeting today, with its own room', () => {
    expect(nextMeeting(cls, { date: '2027-02-16', time: '10:00' })).toEqual({ date: '2027-02-16', time: '16:35:00', location: 'Dana 200' });
  });

  it('skips meetings that already started and office hours, falling back to the class room', () => {
    expect(nextMeeting(cls, { date: '2027-02-16', time: '17:00' })).toEqual({ date: '2027-02-18', time: '11:45:00', location: 'Richards 300' });
  });

  it('starts at the first meeting date and stops after the last', () => {
    expect(nextMeeting(cls, { date: '2027-01-01', time: '08:00' })?.date).toBe('2027-01-12');
    expect(nextMeeting(cls, { date: '2027-04-23', time: '08:00' })).toBeNull();
    expect(nextMeeting({ ...cls, class_patterns: [] }, { date: '2027-02-16', time: '08:00' })).toBeNull();
  });

  it('finds next week’s meeting once a weekly class has met today', () => {
    const weekly = { ...cls, class_patterns: [{ kind: 'meeting', weekdays: [1], start_time: '10:00:00', location: null }] };
    expect(nextMeeting(weekly, { date: '2027-02-15', time: '15:00' })).toEqual({ date: '2027-02-22', time: '10:00:00', location: 'Richards 300' });
  });
});

describe('ownRoom', () => {
  it('names a meeting’s room only when it differs from the class’s', () => {
    expect(ownRoom('Snell Library 033', 'Richards 300')).toBe('Snell Library 033');
    expect(ownRoom('Snell Library 033', null)).toBe('Snell Library 033');
    expect(ownRoom('richards  300', 'Richards 300')).toBeNull();
    expect(ownRoom(null, 'Richards 300')).toBeNull();
  });
});

describe('telHref', () => {
  it('dials the number alone, without its punctuation or extension', () => {
    expect(telHref('(617) 555-0123 x412')).toBe('tel:6175550123');
    expect(telHref('+1 617.555.0123, ext. 9')).toBe('tel:+16175550123');
  });
  it('dials the first number in a longer note, and nothing when there is none', () => {
    expect(telHref('Text: 617-555-0123')).toBe('tel:6175550123');
    expect(telHref('617-555-0123 / 617-555-9999')).toBe('tel:6175550123');
    expect(telHref('617-555-0123 #412')).toBe('tel:6175550123');
    expect(telHref('TBD')).toBeUndefined();
  });
});

describe('dayLabel', () => {
  it('names nearby days and dates further out', () => {
    expect(dayLabel('2027-02-16', '2027-02-16')).toBe('Today');
    expect(dayLabel('2027-02-17', '2027-02-16')).toBe('Tomorrow');
    expect(dayLabel('2027-02-18', '2027-02-16')).toBe('Thu');
    expect(dayLabel('2027-02-23', '2027-02-16')).toBe('Feb 23');
    expect(dayLabel('2027-02-10', '2027-02-16')).toBe('Feb 10');
  });
});
