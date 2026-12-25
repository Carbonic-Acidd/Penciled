import { describe, expect, it } from 'vitest';
import { tipAt } from './swipe-row';

describe('tipAt', () => {
  const lines = [{ x: 90, y: 20, width: 200 }, { x: 90, y: 42, width: 100 }];

  it('keeps the pencil on the end of the line it has drawn, down a wrapped title', () => {
    expect(tipAt(lines, 0)).toEqual({ x: 90, y: 20 });
    expect(tipAt(lines, 0.5)).toEqual({ x: 240, y: 20 });
    expect(tipAt(lines, 0.75)).toEqual({ x: 115, y: 42 });
    expect(tipAt(lines, 1)).toEqual({ x: 190, y: 42 });
  });
});
