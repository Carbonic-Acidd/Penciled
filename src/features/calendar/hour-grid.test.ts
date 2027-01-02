import { describe, expect, it } from 'vitest';
import { dropMinute, pencilRange, rangeLabel, stack, timeParts, titleLines } from './hour-grid';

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

const at = (from: number, to: number) => ({ top: from * 60, bottom: to * 60 });
const slips = (...spans: ReturnType<typeof at>[]) => stack(spans).map(({ lane, span, lanes, depth, clear }) => ({ lane, span, lanes, depth, clear }));

describe('stack', () => {
  it('lays a much later item over an earlier one, stepped in', () => {
    expect(slips(at(11, 13), at(12, 12.75))).toEqual([
      { lane: 0, span: 1, lanes: 1, depth: 0, clear: 60 },
      { lane: 0, span: 1, lanes: 1, depth: 1, clear: 45 },
    ]);
  });

  it('puts items side by side when one would hide the other’s name and start', () => {
    expect(slips(at(9, 10), at(9.5, 10.5))).toEqual([
      { lane: 0, span: 1, lanes: 2, depth: 0, clear: 60 },
      { lane: 1, span: 1, lanes: 2, depth: 0, clear: 60 },
    ]);
  });

  it('spreads a block over lanes to its right that are free for its whole time', () => {
    const [, , , late] = slips(at(9, 12), at(9, 9.75), at(9, 9.75), at(10, 11));
    expect(late).toMatchObject({ lane: 1, span: 2, lanes: 3, depth: 0 });
  });

  it('leaves part of every block’s end in view, so it can still be dragged', () => {
    expect(slips(at(9, 9.75), at(9.25, 11), at(10, 12))).toMatchObject([{ lane: 0 }, { lane: 1 }, { lane: 0, span: 1 }]);
  });

  it('never covers the first 40 minutes of anything', () => {
    const day = [at(9, 17), at(9.25, 10), at(9.75, 12), at(10, 11), at(10.75, 11.5), at(11.5, 12.5)];
    for (const s of stack(day)) expect(s.clear).toBeGreaterThanOrEqual(Math.min(40, s.bottom - s.top));
  });

  it('leaves items that don’t overlap at full width', () => {
    expect(slips(at(9, 10), at(10, 11))).toEqual([
      { lane: 0, span: 1, lanes: 1, depth: 0, clear: 60 },
      { lane: 0, span: 1, lanes: 1, depth: 0, clear: 60 },
    ]);
  });
});

describe('titleLines', () => {
  it('gives the name another line only when the time still fits', () => {
    expect([46, 62, 94].map((px) => titleLines(px))).toEqual([1, 2, 3]);
  });

  it('counts fewer lines when the browser text is larger', () => {
    expect([62, 94].map((px) => titleLines(px, 20))).toEqual([1, 2]);
  });
});

describe('timeParts', () => {
  it('says am or pm once when both ends share it on one day', () => {
    expect(timeParts('10:30am', '11:35am', true)).toEqual({ start: '10:30', end: '–11:35am' });
    expect(timeParts('11:45am', '1:25pm', true)).toEqual({ start: '11:45am', end: '–1:25pm' });
    expect(timeParts('11pm', '1pm', false)).toEqual({ start: '11pm', end: '–1pm' });
    expect(timeParts('5pm', null, false)).toEqual({ start: '5pm', end: '' });
  });
});
