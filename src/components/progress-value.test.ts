import { describe, expect, it } from 'vitest';
import { clampProgress, notchValue, progressLabel } from './progress-value';

describe('clampProgress', () => {
  it('keeps whole percentages from 0 to 100', () => {
    expect(clampProgress(42.4)).toBe(42);
    expect(clampProgress(-5)).toBe(0);
    expect(clampProgress(130)).toBe(100);
    expect(clampProgress(Number.NaN)).toBe(0);
  });
});

describe('notchValue', () => {
  it('fills up to the tapped cell', () => {
    expect(notchValue(0, 3)).toBe(40);
    expect(notchValue(40, 9)).toBe(100);
    expect(notchValue(80, 1)).toBe(20);
  });
  it('tapping the cell that ends the bar steps back one, so 10% goes to 0', () => {
    expect(notchValue(40, 3)).toBe(30);
    expect(notchValue(10, 0)).toBe(0);
    expect(notchValue(100, 9)).toBe(90);
  });
  it('a value between tens shows as its cell, and tapping that cell rounds down', () => {
    expect(notchValue(45, 4)).toBe(40);
    expect(notchValue(45, 5)).toBe(60);
  });
});

describe('progressLabel', () => {
  it('says it in words at the ends', () => {
    expect(progressLabel(0)).toBe('Not started');
    expect(progressLabel(35)).toBe('35%');
    expect(progressLabel(100)).toBe('Finished');
  });
});
