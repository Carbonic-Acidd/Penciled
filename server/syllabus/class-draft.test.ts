import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../shared/colors.js';
import { fitDates, pickColor } from './class-draft.js';

const [BLUE, GREEN, PINK, ORANGE, PURPLE, TEAL] = PRESETS;

describe('pickColor', () => {
  it('picks a color for the subject', () => {
    expect(pickColor('PHYS 1151 Physics for Engineering', [])).toBe(ORANGE);
    expect(pickColor('BIOL 1111 General Biology', [])).toBe(GREEN);
    expect(pickColor('ENGW 1111 First-Year Writing', [])).toBe(PURPLE);
    expect(pickColor('CS 3500 Object-Oriented Design', [])).toBe(BLUE);
  });

  it('skips colors other classes in the semester use (any letter case)', () => {
    expect(pickColor('MATH 2331 Linear Algebra', [BLUE.toUpperCase()])).toBe(TEAL);
    expect(pickColor('Underwater Basket Weaving', [BLUE, GREEN])).toBe(PINK);
  });

  it('takes an unused suggestion by name or hex, and ignores a used one', () => {
    expect(pickColor('MATH 2331 Linear Algebra', [], 'Pink')).toBe(PINK);
    expect(pickColor('MATH 2331 Linear Algebra', [], TEAL)).toBe(TEAL);
    expect(pickColor('MATH 2331 Linear Algebra', [PINK], 'Pink')).toBe(BLUE);
  });

  it('still returns the best fit when every preset is taken', () => {
    expect(pickColor('PHYS 1151', PRESETS)).toBe(ORANGE);
  });
});

describe('fitDates', () => {
  // 2027-01-11 is a Monday; 2027-04-30 is a Friday.
  it('moves to the first and last meeting weekday inside the semester', () => {
    expect(fitDates('2027-01-11', '2027-04-30', [2, 4])).toEqual({ startDate: '2027-01-12', endDate: '2027-04-29' });
    expect(fitDates('2027-01-11', '2027-04-30', [1, 3, 5])).toEqual({ startDate: '2027-01-11', endDate: '2027-04-30' });
  });

  it('keeps the semester dates without meetings or when no meeting day fits', () => {
    expect(fitDates('2027-01-11', '2027-04-30', [])).toEqual({ startDate: '2027-01-11', endDate: '2027-04-30' });
    expect(fitDates('2027-01-11', '2027-01-12', [5])).toEqual({ startDate: '2027-01-11', endDate: '2027-01-12' });
  });
});
