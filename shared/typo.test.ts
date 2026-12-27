import { describe, expect, it } from 'vitest';
import { editDistance, isTypo } from './typo.js';

describe('editDistance', () => {
  it('counts a swap of neighbours as one edit', () => {
    expect(editDistance('calss', 'class')).toBe(1);
    expect(editDistance('differnetial', 'differential')).toBe(1);
    expect(editDistance('statcs', 'statics')).toBe(1);
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('', 'abc')).toBe(3);
  });
});

describe('isTypo', () => {
  it('allows 1 edit from 5 letters, 2 from 8, same first letter', () => {
    expect(isTypo('calss', 'class')).toBe(true);
    expect(isTypo('equaitons', 'equations')).toBe(true);
    expect(isTypo('diferentail', 'differential')).toBe(true);
    expect(isTypo('esay', 'essay')).toBe(true);
    expect(isTypo('quit', 'quiz')).toBe(false);
    expect(isTypo('lap', 'lab')).toBe(false);
    expect(isTypo('physical', 'physics')).toBe(false);
    expect(isTypo('xlass', 'class')).toBe(false);
    expect(isTypo('status', 'statics')).toBe(false);
  });
});
