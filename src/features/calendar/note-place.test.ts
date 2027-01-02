import { describe, expect, it } from 'vitest';
import { notePlace } from './note-place';

const bounds = { left: 100, top: 100, right: 900, bottom: 700 };
const note = { width: 240, height: 300 };

describe('the note over a day with more than fits', () => {
  it('sits on its cell, a little larger, growing from the cell corner', () => {
    expect(notePlace({ left: 300, top: 200 }, note, bounds)).toEqual({ left: 290, top: 190, maxHeight: 600, originX: 10, originY: 10 });
  });
  it('stays inside the right and bottom edges', () => {
    expect(notePlace({ left: 800, top: 600 }, note, bounds)).toMatchObject({ left: 660, top: 400, originX: 140, originY: 200 });
  });
  it('stays inside the left and top edges', () => {
    expect(notePlace({ left: 100, top: 100 }, note, bounds)).toMatchObject({ left: 100, top: 100 });
  });
  it('caps a very long day at the room there is, so it scrolls', () => {
    expect(notePlace({ left: 300, top: 500 }, { width: 240, height: 2000 }, bounds)).toMatchObject({ top: 100, maxHeight: 600 });
  });
});
