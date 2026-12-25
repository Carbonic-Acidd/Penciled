import { describe, expect, it } from 'vitest';
import { dropMinute, pencilRange, rangeLabel } from './hour-grid';

describe('dropMinute', () => {
  it('keeps the time when a drag only changes the day', () => {
    expect(dropMinute(23 * 60 + 59, 0)).toBe(23 * 60 + 59);
    expect(dropMinute(10 * 60 + 50, 3)).toBe(10 * 60 + 50);
  });

  it('moves by whole 15-minute steps from the item’s own time', () => {
    expect(dropMinute(10 * 60 + 50, 64)).toBe(11 * 60 + 50);
    expect(dropMinute(10 * 60 + 50, -16)).toBe(10 * 60 + 35);
  });

  it('stays within the day', () => {
    expect(dropMinute(23 * 60 + 59, 64)).toBe(23 * 60 + 59);
    expect(dropMinute(30, -128)).toBe(0);
  });
});

describe('pencilRange', () => {
  const HOUR = 64;

  it('snaps both ends to the nearest 15 minutes', () => {
    expect(pencilRange(14 * HOUR + 5, 15.25 * HOUR - 6)).toEqual({ start: 14 * 60, end: 15 * 60 + 15 });
    expect(pencilRange(14 * HOUR - 5, 15.25 * HOUR + 6)).toEqual({ start: 14 * 60, end: 15 * 60 + 15 });
  });

  it('puts the start first when dragging up', () => {
    expect(pencilRange(16 * HOUR, 14.5 * HOUR)).toEqual({ start: 14 * 60 + 30, end: 16 * 60 });
  });

  it('is at least 15 minutes, on the side the drag goes to', () => {
    expect(pencilRange(9 * HOUR - 4, 9 * HOUR + 4)).toEqual({ start: 9 * 60, end: 9 * 60 + 15 });
    expect(pencilRange(9 * HOUR + 4, 9 * HOUR - 4)).toEqual({ start: 8 * 60 + 45, end: 9 * 60 });
  });

  it('stays inside the day and can end at midnight', () => {
    expect(pencilRange(22 * HOUR, 40 * HOUR)).toEqual({ start: 22 * 60, end: 24 * 60 });
    expect(pencilRange(2 * HOUR, -300)).toEqual({ start: 0, end: 2 * 60 });
    expect(pencilRange(24 * HOUR - 2, 24 * HOUR + 30)).toEqual({ start: 23 * 60 + 45, end: 24 * 60 });
    expect(pencilRange(2, -30)).toEqual({ start: 0, end: 15 });
  });
});

describe('rangeLabel', () => {
  it('says am or pm once when both ends share it', () => {
    expect(rangeLabel(14 * 60, 15 * 60 + 15)).toBe('2–3:15pm');
    expect(rangeLabel(10 * 60 + 45, 12 * 60 + 15)).toBe('10:45am–12:15pm');
  });

  it('keeps both when the end is midnight', () => {
    expect(rangeLabel(22 * 60 + 30, 24 * 60)).toBe('10:30pm–12am');
    expect(rangeLabel(0, 24 * 60)).toBe('12am–12am');
  });
});
