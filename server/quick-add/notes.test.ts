import { describe, expect, it } from 'vitest';
import { addNotes, combineNotes, writeNotes } from './notes.js';

describe('writeNotes', () => {
  it('keeps one thing as the sentence it is and lists several as bullets', () => {
    expect(writeNotes(['Bring my insurance card.'])).toBe('Bring my insurance card.');
    expect(writeNotes(['milk', 'eggs', 'candles'])).toBe('• milk\n• eggs\n• candles');
  });

  it('drops bullets the model wrote itself, and blanks', () => {
    expect(writeNotes(['- milk', '* eggs\n• candles', '  '])).toBe('• milk\n• eggs\n• candles');
    expect(writeNotes([' ', ''])).toBe('');
  });

  it('keeps a dash or number that belongs to the note', () => expect(writeNotes(['-5 degrees out', '2 cakes'])).toBe('• -5 degrees out\n• 2 cakes'));
});

describe('addNotes', () => {
  it('goes under what is there, joining a list that has started', () => {
    expect(addNotes(null, ['Gate code 4412'])).toBe('Gate code 4412');
    expect(addNotes('Gate code 4412', ['Park in back'])).toBe('Gate code 4412\nPark in back');
    expect(addNotes('Gate code 4412', ['milk', 'eggs'])).toBe('Gate code 4412\n• milk\n• eggs');
    expect(addNotes('• milk\n• eggs\n', ['candles'])).toBe('• milk\n• eggs\n• candles');
  });
});

describe('combineNotes', () => {
  it('keeps both when one sentence adds to the same notes twice', () => {
    expect(combineNotes('Old\nfirst', 'Old\nsecond', 'Old')).toBe('Old\nfirst\nsecond');
    expect(combineNotes('first', 'second', null)).toBe('first\nsecond');
    expect(combineNotes('• milk\n• eggs', 'candles', null)).toBe('• milk\n• eggs\n• candles');
    expect(combineNotes('Old\nfirst', 'All new', 'Old')).toBe('All new');
  });
});
