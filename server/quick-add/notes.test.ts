import { describe, expect, it } from 'vitest';
import { notesAfter, writeNotes } from './notes.js';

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

describe('notesAfter', () => {
  const add = (...notes: string[]) => ({ notes, replace: false });
  const replace = (...notes: string[]) => ({ notes, replace: true });

  it('adds under what is there, joining a list that has started', () => {
    expect(notesAfter(null, [add('Gate code 4412')])).toBe('Gate code 4412');
    expect(notesAfter('Gate code 4412', [add('Park in back')])).toBe('Gate code 4412\nPark in back');
    expect(notesAfter('Gate code 4412', [add('milk', 'eggs')])).toBe('Gate code 4412\n• milk\n• eggs');
    expect(notesAfter('• milk\n• eggs\n', [add('candles')])).toBe('• milk\n• eggs\n• candles');
  });

  it('replaces or clears', () => {
    expect(notesAfter('Old', [replace('New')])).toBe('New');
    expect(notesAfter('Old', [replace()])).toBeNull();
  });

  it('keeps every change when one sentence makes several', () => {
    expect(notesAfter('Old', [add('first'), add('second')])).toBe('Old\nfirst\nsecond');
    expect(notesAfter('Old', [replace(), add('Bring card')])).toBe('Bring card');
    expect(notesAfter('Bring card', [add('Park in back'), replace('Bring card and forms')])).toBe('Bring card and forms\nPark in back');
  });
});
