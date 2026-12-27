import { describe, expect, it } from 'vitest';
import { isListed, listEdit, outsideMarker, pencilLine, readLines, toggleBox, toggleChecklist } from './checklist';

const box = '☐\u2002';
const ticked = '☒\u2002';

describe('checkable lines in a note', () => {
  it('reads ticked, open and plain lines', () => {
    expect(readLines(`${box}Milk\n${ticked}Eggs\nplain ☐ inside`).map((l) => [l.check, l.text])).toEqual([['open', 'Milk'], ['done', 'Eggs'], ['none', 'plain ☐ inside']]);
  });

  it('ticks and unticks without moving any other character', () => {
    expect(toggleBox(`a\n${box}Milk`, 2)).toBe(`a\n${ticked}Milk`);
    expect(toggleBox(`a\n${ticked}Milk`, 2)).toBe(`a\n${box}Milk`);
  });

  it('makes every selected line checkable, skipping blank ones, and keeps the selection on its words', () => {
    expect(toggleChecklist({ body: 'Milk\n\nEggs\nTea', start: 2, end: 10 })).toEqual({ body: `${box}Milk\n\n${box}Eggs\nTea`, start: 4, end: 14 });
  });

  it('turns lines back into plain text when all of them are checkable', () => {
    expect(toggleChecklist({ body: `${box}Milk\n${ticked}Eggs`, start: 0, end: 13 })).toEqual({ body: 'Milk\nEggs', start: 0, end: 9 });
  });

  it('starts a box on an empty note', () => {
    expect(toggleChecklist({ body: '', start: 0, end: 0 })).toEqual({ body: box, start: 2, end: 2 });
  });

  it('starts another box on Enter, unticked', () => {
    expect(listEdit(`${ticked}Milk`, `${ticked}Milk\n`, 7)).toEqual({ body: `${ticked}Milk\n${box}`, caret: 9 });
  });

  it('ends the list on Enter in an empty box', () => {
    expect(listEdit(`${box}Milk\n${box}`, `${box}Milk\n${box}\n`, 10)).toEqual({ body: `${box}Milk\n`, caret: 7 });
  });

  it('adds a line in the middle of a list', () => {
    expect(listEdit(`${box}a\n${box}b`, `${box}a\n\n${box}b`, 4)).toEqual({ body: `${box}a\n${box}\n${box}b`, caret: 6 });
  });

  it('keeps the tick with the words on Enter at their start', () => {
    expect(listEdit(`${ticked}Milk`, `${ticked}\nMilk`, 3)).toEqual({ body: `${box}\n${ticked}Milk`, caret: 5 });
    expect(listEdit(`a\n${box}Milk`, `a\n${box}\nMilk`, 5)).toEqual({ body: `a\n${box}\n${box}Milk`, caret: 7 });
  });

  it('leaves Enter on a plain line alone', () => {
    expect(listEdit('Milk', 'Milk\n', 5)).toBeNull();
  });

  it.each([
    ['the last character of a plain line under a list', `${box}Milk\nx`, `${box}Milk\n`, 7],
    ['a blank line after a list', `${box}Milk\n\n`, `${box}Milk\n`, 7],
    ['a whole plain line between an item and a plain line', `${box}a\nxyz\nb`, `${box}a\nb`, 4],
    ['a whole box at once', `${box}a\n${box}b`, `${box}a\nb`, 4],
    ['the only character under an empty box', `${box}\nx`, `${box}\n`, 3],
  ])('takes no deletion for Enter: %s', (_, before, after, caret) => {
    expect(listEdit(before, after, caret)).toBeNull();
  });

  it('makes a line plain on Backspace at the start of its words', () => {
    expect(listEdit(`a\n${box}Milk`, 'a\n☐Milk', 3)).toEqual({ body: 'a\nMilk', caret: 2 });
  });

  it('keeps the caret out from under a box, and lets Left reach the line above', () => {
    const body = `ab\n${box}c`;
    expect(outsideMarker(body, 3, { body, at: 6 })).toBe(5);
    expect(outsideMarker(body, 4, { body, at: 5 })).toBe(2);
    expect(outsideMarker(body, 2, { body, at: 4 })).toBe(2);
  });

  it('keeps the caret on its line for Home, and after an undone tick', () => {
    const body = `ab\n${box}c`;
    expect(outsideMarker(body, 3, { body, at: 5 })).toBe(5);
    expect(outsideMarker(body, 4, { body: `ab\n${ticked}c`, at: 5 })).toBe(5);
  });

  it('counts only its own marker, so pasted look-alikes stay plain text', () => {
    expect(readLines('☑ Milk\n[ ] Eggs\n☐ typed with a space').map((l) => l.check)).toEqual(['none', 'none', 'none']);
  });

  it('leaves a pasted copy of the next line alone', () => {
    const before = `${box}Milk`;
    expect(listEdit(before, `${box}Milk\n${box}Milk`, 7)).toBeNull();
  });

  it('drops the box of a line joined onto the one above', () => {
    expect(listEdit(`${box}Milk\n${box}Eggs`, `${box}Milk${box}Eggs`, 6)).toEqual({ body: `${box}MilkEggs`, caret: 6 });
    expect(listEdit(`Milk\n${ticked}Eggs`, `Mi${ticked}Eggs`, 2)).toEqual({ body: 'MiEggs', caret: 2 });
  });

  it('says whether the chosen lines are all items', () => {
    expect(isListed({ body: `${box}Milk\nEggs`, start: 3, end: 3 })).toBe(true);
    expect(isListed({ body: `${box}Milk\nEggs`, start: 0, end: 11 })).toBe(false);
    expect(isListed({ body: '', start: 0, end: 0 })).toBe(false);
  });

  it('draws a line as wide as the words', () => {
    expect(pencilLine(100, 3)).toMatch(/^M0 [\d.]+(Q[\d. ]+)+$/);
    expect(pencilLine(100, 3)).toContain(' 100 ');
  });
});
