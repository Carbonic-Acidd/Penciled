import { describe, expect, it } from 'vitest';
import { HttpError } from '../http.js';
import { failureMessage } from './failure.js';

describe('failureMessage', () => {
  it.each([
    ['Couldn’t find essay to mark done.', 'Failed: Couldn’t find essay to mark done.'],
    ['CS 3500 doesn’t meet Sat, so nothing was marked done.', 'Failed: CS 3500 doesn’t meet Sat.'],
    ['Diff eq or lin alg? Say which one, so nothing was marked done.', 'Failed: Diff eq or lin alg? Say which one.'],
    ['That’s more than 31 days at once, so nothing was changed. Say a shorter stretch.', 'Failed: That’s more than 31 days at once. Say a shorter stretch.'],
  ])('keeps only the why: %s', (message, title) => {
    expect(failureMessage(new HttpError(422, message), 'x').title).toBe(title);
  });

  it('names a long request briefly, so the why still fits', () => {
    const said = 'cancel my statistics for engineers class and my lab on the thirty first of november since I will be away';
    const { title } = failureMessage(new HttpError(422, `“${said}”: There’s no November 31, so nothing was changed.`), said);
    expect(title).toBe('Failed: “cancel my statistics for engi…”: There’s no November 31.');
  });

  it('says how to fix a request with no key in it', () => {
    expect(failureMessage(new HttpError(401, 'Missing bearer token', 'no_key'), '').title).toBe('Failed: No key was sent. Put Bearer and a space before it in the shortcut.');
  });

  it('stays small enough to push however long the sentence was', () => {
    const words = '🎓'.repeat(2000);
    const message = failureMessage(new HttpError(422, `Couldn’t find ${words} to mark done.`), words);
    expect(Buffer.byteLength(JSON.stringify(message))).toBeLessThan(2000);
  });
});
