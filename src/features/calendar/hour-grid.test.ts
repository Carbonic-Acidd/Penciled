import { describe, expect, it } from 'vitest';
import { dropMinute } from './hour-grid';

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
