import { describe, expect, it } from 'vitest';
import { springCurve } from './spring';

describe('springCurve', () => {
  it('follows a critically damped spring (no bounce): starts at 0, only rises, ends at 1', () => {
    const { points } = springCurve(0.45);
    expect(points[0]).toBe(0);
    expect(points.at(-1)).toBe(1);
    expect(points.every((p, k) => k === 0 || p >= points[k - 1])).toBe(true);
    expect(Math.max(...points)).toBe(1);
  });

  it('matches x(t) = 1 − (1 + ωt)e^(−ωt) with ω = 2π / duration', () => {
    const duration = 0.5;
    const { points, ms } = springCurve(duration);
    const w = (2 * Math.PI) / duration;
    const t = (ms / 1000) * (10 / 40);
    expect(points[10]).toBeCloseTo(1 - (1 + w * t) * Math.exp(-w * t), 2);
  });

  it('runs until settled, a little past its perceptual duration', () => {
    expect(springCurve(0.45).ms).toBeGreaterThan(450);
    expect(springCurve(0.45).ms).toBeLessThan(750);
  });
});
