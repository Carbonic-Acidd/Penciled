import { describe, expect, it } from 'vitest';
import { pulledBy } from './pull-to-refresh';

describe('pulledBy', () => {
  it('follows the finger at first, then gives less and less', () => {
    expect(pulledBy(0)).toBe(0);
    expect(pulledBy(10)).toBeGreaterThan(9);
    expect(pulledBy(200) - pulledBy(190)).toBeLessThan(2);
  });
  it('never goes above the top or past its longest pull', () => {
    expect(pulledBy(-80)).toBe(0);
    expect(pulledBy(5000)).toBeLessThanOrEqual(110);
  });
});
