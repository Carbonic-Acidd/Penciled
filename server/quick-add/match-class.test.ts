import { describe, expect, it } from 'vitest';
import { matchClass } from './quick-add.js';

const classes = [
  { id: 'cs', name: 'CS 3500 Object-Oriented Design' },
  { id: 'math', name: 'MATH 2331 Linear Algebra' },
  { id: 'phys', name: 'PHYS 1151 Physics' },
  { id: 'diffeq', name: 'MATH 2341 Differential Equations and Linear Algebra' },
];

describe('matchClass', () => {
  it('matches by course code with or without a space', () => {
    expect(matchClass('cs3500 quiz friday', classes)?.id).toBe('cs');
    expect(matchClass('MATH 2331 exam Monday', classes)?.id).toBe('math');
  });
  it('matches by a distinctive name word', () => {
    expect(matchClass('Physics midterm Jan 13', classes)?.id).toBe('phys');
    expect(matchClass('algebra homework due Friday', classes)?.id).toBe('math');
  });
  it('matches an abbreviation of two name words in a row', () => {
    expect(matchClass('I have a diff eq test on friday', classes)?.id).toBe('diffeq');
    expect(matchClass('lin alg exam thursday', classes)?.id).toBe('math');
    expect(matchClass('object oriented quiz', classes)?.id).toBe('cs');
    expect(matchClass('diff homework', classes)).toBeUndefined();
    const intros = [{ id: 'psy', name: 'Introduction to Psychology' }, { id: 'prog', name: 'Introduction to Programming' }];
    expect(matchClass('intro to programming quiz friday', intros)?.id).toBe('prog');
  });
  it('ignores generic words and non-matches', () => {
    expect(matchClass('Design club project', classes)).toBeUndefined();
    expect(matchClass('Generate club meeting', classes)).toBeUndefined();
  });
});
