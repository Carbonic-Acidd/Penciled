import { describe, expect, it } from 'vitest';
import { happensBy, moveEndDate, newEventTimes, savedEventPath } from './new-event';

const today = '2026-12-25';
const noon = { startTime: '12:00', endTime: '13:00', multiDay: false };

describe('newEventTimes', () => {
  it('starts at noon today when nothing was picked', () => {
    expect(newEventTimes({ date: null, start: null, end: null, today })).toEqual({ ...noon, startDate: today, endDate: today });
  });

  it('takes the day and times that were picked', () => {
    expect(newEventTimes({ date: '2027-03-14', start: '01:00', end: '04:15', today }))
      .toEqual({ startDate: '2027-03-14', startTime: '01:00', endDate: '2027-03-14', endTime: '04:15', multiDay: false });
  });

  it('ends on the next day when the end is midnight', () => {
    expect(newEventTimes({ date: '2026-12-31', start: '22:30', end: '00:00', today }))
      .toEqual({ startDate: '2026-12-31', startTime: '22:30', endDate: '2027-01-01', endTime: '00:00', multiDay: true });
  });

  it.each([
    ['24:00', '25:00'],
    ['9:00', '10:00'],
    ['09:00', null],
    ['09:00', '09:60'],
    ['09:00', '09:00'],
    ['15:00', '14:00'],
    ['09:00\n', '10:00'],
    ['noon', '<b>'],
  ])('ignores times %j to %j', (start, end) => {
    expect(newEventTimes({ date: '2027-01-05', start, end, today })).toEqual({ ...noon, startDate: '2027-01-05', endDate: '2027-01-05' });
  });

  it.each(['garbage', '2026-99-99', '2026-02-31', '2026-1-5'])('ignores the date %j', (date) => {
    expect(newEventTimes({ date, start: '22:30', end: '00:00', today })).toMatchObject({ startDate: today, endDate: '2026-12-26' });
  });
});

describe('moveEndDate', () => {
  it.each([
    ['a week later', '2026-12-18', '2026-12-19', '2026-12-25', '2026-12-26'],
    ['a week earlier', '2026-12-18', '2026-12-19', '2026-12-11', '2026-12-12'],
    ['over a daylight-saving change', '2027-03-12', '2027-03-15', '2027-03-13', '2027-03-16'],
    ['into the next year', '2026-12-29', '2026-12-31', '2026-12-31', '2027-01-02'],
    ['nowhere when it is one day', '2026-12-18', '2026-12-18', '2026-12-20', '2026-12-20'],
  ])('keeps the length when the start moves %s', (_name, start, end, newStart, newEnd) => {
    expect(moveEndDate({ start, end, newStart })).toBe(newEnd);
  });

  it.each([
    ['the start is cleared', '2026-12-18', '2026-12-19', '', '2026-12-19'],
    ['the end is empty', '2026-12-18', '', '2026-12-25', ''],
    ['the typed year is too long', '2026-12-18', '2026-12-19', '12026-12-18', '2026-12-19'],
  ])('leaves the end alone while %s', (_name, start, end, newStart, newEnd) => {
    expect(moveEndDate({ start, end, newStart })).toBe(newEnd);
  });
});

describe('happensBy', () => {
  const [monday, sunday] = ['2027-03-01', '2027-02-28'];
  it.each([
    ['its first day is the last day', monday, [1], monday, true],
    ['it ends before it starts', monday, [1], sunday, false],
    ['it ends before its weekday comes around', monday, [5], '2027-03-04', false],
    ['one of its weekdays comes in time', monday, [0, 5], '2027-03-05', true],
    ['it ends years later', monday, [0], '2030-01-01', true],
    ['the year is still being typed', '20270-03-01', [1], '2027-03-01', false],
  ])('%s', (_, start, weekdays, until, expected) => {
    expect(happensBy(start, weekdays, until)).toBe(expected);
  });
});

describe('savedEventPath', () => {
  it('goes back to the week or day it was drawn on', () => {
    expect(savedEventPath('week', '2027-01-05')).toBe('/?view=week&date=2027-01-05');
    expect(savedEventPath('day', '2027-01-05')).toBe('/?view=day&date=2027-01-05');
  });

  it('goes to the month otherwise', () => {
    expect(savedEventPath(null, '2027-01-05')).toBe('/?date=2027-01-05');
    expect(savedEventPath('week&open=x', '2027-01-05')).toBe('/?date=2027-01-05');
  });
});
