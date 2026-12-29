import { describe, expect, it } from 'vitest';
import { lineSpan } from './open-note';

describe('finding the line again in the note', () => {
  const body = 'towel\nlocker 214\nshoes\nlocker 214';

  it('takes the line at its place', () => {
    expect(lineSpan(body, { index: 3, text: 'locker 214' })).toEqual([23, 33]);
  });

  it('follows a line that has moved', () => {
    expect(lineSpan(`new\n${body}`, { index: 3, text: 'shoes' })).toEqual([21, 26]);
  });

  it('gives up on a line that is gone', () => {
    expect(lineSpan(body, { index: 0, text: 'socks' })).toBeNull();
  });
});
