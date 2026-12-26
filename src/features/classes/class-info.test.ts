import { describe, expect, it } from 'vitest';
import { dayLabel, nextMeeting, semesterWeek, splitName } from './class-info';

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

describe('dayLabel', () => {
  it('names nearby days and dates further out', () => {
    expect(dayLabel('2027-02-16', '2027-02-16')).toBe('Today');
    expect(dayLabel('2027-02-17', '2027-02-16')).toBe('Tomorrow');
    expect(dayLabel('2027-02-18', '2027-02-16')).toBe('Thu');
    expect(dayLabel('2027-02-23', '2027-02-16')).toBe('Feb 23');
    expect(dayLabel('2027-02-10', '2027-02-16')).toBe('Feb 10');
  });
});

describe('semesterWeek', () => {
  const fall = { start_date: '2026-09-09', end_date: '2026-12-18' };

  it('counts Sunday to Saturday weeks from the one the semester starts in', () => {
    expect(semesterWeek(fall, '2026-09-09')).toMatchObject({ week: 1, weeks: 15 });
    expect(semesterWeek(fall, '2026-09-12')).toMatchObject({ week: 1 });
    expect(semesterWeek(fall, '2026-09-13')).toMatchObject({ week: 2 });
    expect(semesterWeek(fall, '2026-12-18')).toMatchObject({ week: 15, weeks: 15 });
  });

  it('keeps counting across the new year and the clock change', () => {
    expect(semesterWeek({ start_date: '2026-12-28', end_date: '2027-04-02' }, '2027-03-14')).toMatchObject({ week: 12, weeks: 14 });
  });

  it('gives how much of the ruler is behind you, today included', () => {
    const twoWeeks = { start_date: '2027-01-03', end_date: '2027-01-16' };
    expect(semesterWeek(twoWeeks, '2027-01-03')?.share).toBeCloseTo(1 / 14);
    expect(semesterWeek(twoWeeks, '2027-01-09')?.share).toBeCloseTo(0.5);
    expect(semesterWeek(twoWeeks, '2027-01-16')?.share).toBe(1);
  });

  it('is nothing before the semester starts and after it ends', () => {
    expect(semesterWeek(fall, '2026-09-08')).toBeNull();
    expect(semesterWeek(fall, '2026-12-19')).toBeNull();
  });
});
