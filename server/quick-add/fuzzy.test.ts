import { describe, expect, it } from 'vitest';
import { editDistance, isShortFor, isTypo, matchTitle, tokens, wordSimilarity } from './fuzzy.js';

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

describe('wordSimilarity', () => {
  it('scores same word, shortenings, prefixes and typos', () => {
    expect(wordSimilarity('problem', 'problem')).toBe(1);
    expect(wordSimilarity('hw', 'homework')).toBe(0.9);
    expect(wordSimilarity('pset', 'problem')).toBe(0.9);
    expect(wordSimilarity('eq', 'equations')).toBe(0.9);
    expect(wordSimilarity('prob', 'problem')).toBe(0.9);
    expect(wordSimilarity('refl', 'reflection')).toBe(0.8);
    expect(wordSimilarity('problems', 'problem')).toBe(0.8);
    expect(wordSimilarity('desgin', 'design')).toBe(0.75);
    expect(wordSimilarity('4', '04')).toBe(1);
    expect(wordSimilarity('4', '5')).toBe(0);
    expect(wordSimilarity('dentist', 'design')).toBe(0);
  });
});

describe('matchTitle', () => {
  it('splits "#4" and "HW4" into words and numbers', () => {
    expect(tokens('Design Problem #4')).toEqual(['design', 'problem', '4']);
    expect(tokens('HW4')).toEqual(['hw', '4']);
  });
  it('reports strong words, coverage, number clashes and unexplained words', () => {
    expect(matchTitle(['design', 'prob', '4', 'statics', 'hw'], 'Design Problem 4')).toMatchObject({ strong: 2, covered: true, numberClash: false, extra: ['statics'] });
    expect(matchTitle(['design', 'problem', '3'], 'Design Problem 4')).toMatchObject({ numberClash: true });
    // Kind words help but never make a match alone.
    expect(matchTitle(['physics', 'homework'], 'Statics homework')).toMatchObject({ strong: 0, score: 0.5, extra: ['physics'] });
    expect(matchTitle(['dentist', 'appointment'], 'Generate club meeting')).toMatchObject({ strong: 0, score: 0 });
  });
  it('counts said kind words of the title ("midterm" for Midterm 2)', () => {
    expect(matchTitle(['midterm'], 'Midterm 2')).toMatchObject({ strong: 0, covered: false, weakMatched: 1 });
    expect(matchTitle(['homework', '9'], 'Homework 9')).toMatchObject({ covered: true, weakMatched: 1, numberClash: false });
    expect(matchTitle(['problem', 'set', '12'], 'Problem Set 6')).toMatchObject({ numberClash: true });
  });
  it('knows shortenings', () => {
    expect(isShortFor('phys', 'physics')).toBe(true);
    expect(isShortFor('phys', 'physical')).toBe(false);
  });
});
