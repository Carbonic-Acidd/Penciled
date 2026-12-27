import { describe, expect, it } from 'vitest';
import { addedMessage, findLine, lineAt, sameLine } from './line-sentence';

const note = 'ideas\n- dentist thu 3pm  \n\n2. lab fri\n• \n10.30 standup';

describe('lineAt', () => {
  it('reads the whole line the caret is on', () => {
    for (const caret of [6, 12, note.indexOf('\n\n')]) expect(lineAt(note, caret).sentence).toBe('dentist thu 3pm');
    expect(lineAt(note, 0).sentence).toBe('ideas');
    expect(lineAt(note, 5).sentence).toBe('ideas');
  });

  it('leaves bullets and numbers out of the sentence', () => {
    expect(lineAt(note, note.indexOf('lab')).sentence).toBe('lab fri');
    expect(lineAt(note, note.indexOf('10.30')).sentence).toBe('10.30 standup');
    expect(note.slice(lineAt(note, 8).from, lineAt(note, 8).to)).toBe('dentist thu 3pm');
  });

  it('leaves a checkbox out of the sentence', () => {
    for (const box of ['☐', '☒']) expect(lineAt(`${box}\u2002dentist thu 3pm`, 5).sentence).toBe('dentist thu 3pm');
  });

  it('has nothing to send on an empty line or a lone bullet', () => {
    expect(lineAt(note, note.indexOf('\n\n') + 1).sentence).toBe('');
    expect(lineAt(note, note.indexOf('• ') + 2).sentence).toBe('');
    expect(lineAt('', 0).sentence).toBe('');
  });
});

describe('findLine', () => {
  it('finds a sent line again after lines move above it', () => {
    expect(findLine(`new\n${note}`, 'lab fri')?.from).toBe(note.indexOf('lab') + 4);
    expect(findLine(note, 'lab friday')).toBeUndefined();
  });

  it('tells identical lines apart by which one they are', () => {
    const twice = 'gym 7am\nrest\n- gym 7am';
    expect([lineAt(twice, 0).nth, lineAt(twice, twice.length).nth]).toEqual([0, 1]);
    expect(findLine(twice, 'gym 7am', 1)?.start).toBe(twice.indexOf('- gym'));
    expect(findLine(twice, 'gym 7am', 2)).toBeUndefined();
  });
});

describe('addedMessage', () => {
  const summary = 'Dentist Thu 3–4pm';

  it('says Added only for one new item', () => {
    expect(addedMessage({ summary, action: 'add', items: ['one'] })).toBe(`Added ${summary}`);
    expect(addedMessage({ summary, action: 'add' })).toBe(`Added ${summary}`);
    expect(addedMessage({ summary, action: 'add', items: ['one', 'two'] })).toBe(summary);
    expect(addedMessage({ summary, action: 'done', items: ['one'] })).toBe(summary);
  });
});

describe('sameLine', () => {
  it('keeps the same words on two notes apart', () => {
    expect(sameLine({ tabId: 'a', sentence: 'gym', nth: 0 }, { tabId: 'b', sentence: 'gym', nth: 0 })).toBe(false);
    expect(sameLine({ tabId: 'a', sentence: 'gym', nth: 0 }, { tabId: 'a', sentence: 'gym', nth: 1 })).toBe(false);
    expect(sameLine({ tabId: 'a', sentence: 'gym', nth: 0 }, { tabId: 'a', sentence: 'gym', nth: 0 })).toBe(true);
  });
});
