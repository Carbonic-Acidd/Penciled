import { describe, expect, it } from 'vitest';
import { shade } from './pencil-bar';

const xs = (d: string) => d.slice(1).split(' ').filter((_, n) => n % 2 === 0).map(Number);
const ys = (d: string) => d.slice(1).split(' ').filter((_, n) => n % 2 === 1).map(Number);

describe('shade', () => {
  it('keeps every stroke inside the bar it is drawn in', () => {
    for (const [width, offset] of [[14, 0], [130, 1.3], [220, 0]]) {
      const d = shade(width, 3, offset);
      expect(Math.min(...xs(d))).toBeGreaterThanOrEqual(0);
      expect(Math.max(...xs(d))).toBeLessThanOrEqual(width);
      expect(Math.min(...ys(d))).toBeGreaterThanOrEqual(0);
      expect(Math.max(...ys(d))).toBeLessThanOrEqual(14);
    }
  });
  it('draws more strokes for a longer bar, the same ones every time', () => {
    expect(xs(shade(130, 1)).length).toBeGreaterThan(xs(shade(40, 1)).length);
    expect(shade(130, 1)).toBe(shade(130, 1));
  });
});
