import { afterEach, describe, expect, it, vi } from 'vitest';
import { erase, scrubPlan } from './erase';

const el = () => {
  const classes = new Set<string>();
  return { classList: { add: (c: string) => classes.add(c) }, classes } as unknown as Element & { classes: Set<string> };
};
const motion = (reduced: boolean) => vi.stubGlobal('matchMedia', () => ({ matches: reduced }));

describe('erase', () => {
  afterEach(() => (vi.unstubAllGlobals(), vi.useRealTimers()));

  it('wipes the row, then resolves after the animation', async () => {
    motion(false);
    vi.useFakeTimers();
    const row = el();
    let done = false;
    void erase(row).then(() => (done = true));
    expect(row.classes.has('erasing')).toBe(true);
    await vi.advanceTimersByTimeAsync(259);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
  });

  it('resolves at once with reduced motion, leaving the row alone', async () => {
    motion(true);
    const row = el();
    await erase(row);
    expect(row.classes.has('erasing')).toBe(false);
  });

  it('resolves at once without an element', async () => {
    motion(false);
    await expect(erase(null)).resolves.toBeUndefined();
  });
});

describe('scrubPlan', () => {
  const box = (left: number, top: number, right: number, bottom: number) => ({ left, top, right, bottom });

  it('gives one line three passes back and forth along the line, over the text only', () => {
    const { points, end, across } = scrubPlan(box(0, 100, 600, 158), box(80, 118, 220, 138), false);
    expect(across).toBe(true);
    expect(points).toHaveLength(4);
    expect(new Set(points.map((p) => p.y))).toEqual(new Set([128]));
    expect(points.map((p) => p.x)).toEqual([78, 226, 78, 226]);
    expect(points.every((p, i) => i === 0 || p.t > points[i - 1].t)).toBe(true);
    expect(end).toBe(points[3].t);
  });

  it('zigzags down a tall hour-grid block, inside it, in under a second', () => {
    const { points, end, across } = scrubPlan(box(10, 0, 130, 180), box(20, 6, 90, 50), true);
    expect(across).toBe(false);
    expect(points.length).toBeGreaterThanOrEqual(5);
    expect(points.length).toBeLessThanOrEqual(8);
    for (const p of points) {
      expect(p.x).toBeGreaterThanOrEqual(14);
      expect(p.x).toBeLessThanOrEqual(126);
      expect(p.y).toBeGreaterThan(0);
      expect(p.y).toBeLessThan(180);
    }
    expect(points.every((p, i) => i === 0 || p.y > points[i - 1].y)).toBe(true);
    expect(end).toBeLessThan(1100);
  });

  it('still scrubs a tiny chip with some width', () => {
    const { points } = scrubPlan(box(0, 0, 40, 18), box(8, 2, 12, 16), false);
    expect(points[1].x - points[0].x).toBeGreaterThanOrEqual(28);
  });
});
