import { describe, expect, it } from 'vitest';
import { clampProgress, notchTurn, notchValue, progressLabel } from './progress-value';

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

describe('notchTurn', () => {
  const turns = (from: number, to: number) => Array.from({ length: 10 }, (_, cell) => notchTurn(from, to, cell));
  it('shades up from the notch the bar ended in', () => {
    expect(turns(25, 70).slice(2, 7)).toEqual([0, 1, 2, 3, 4]);
    expect(turns(0, 100)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
  it('rubs out from the end backwards', () => {
    expect(turns(70, 40).slice(4, 7)).toEqual([2, 1, 0]);
    expect(turns(45, 0).slice(0, 5)).toEqual([4, 3, 2, 1, 0]);
  });
  it('never makes a notch that stays as it was wait', () => {
    expect(turns(70, 80).slice(0, 8)).toEqual(Array(8).fill(0));
    expect(turns(30, 20).slice(3)).toEqual(Array(7).fill(0));
  });
});

describe('progressLabel', () => {
  it('says it in words at the ends', () => {
    expect(progressLabel(0)).toBe('Not started');
    expect(progressLabel(35)).toBe('35%');
    expect(progressLabel(100)).toBe('Finished');
  });
});
