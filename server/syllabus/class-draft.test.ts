import { describe, expect, it } from 'vitest';
import { PRESETS } from '../../shared/colors.js';
import { pickColor } from './class-draft.js';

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
