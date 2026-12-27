import { describe, expect, it } from 'vitest';
import { dragVelocity, pastSlop, readIntent, resist, turnOnRelease, unresist } from './swipe-math';

describe('reading a touch on a note', () => {
  it('takes only a drag that starts out sideways and soon', () => {
    expect(readIntent({ dx: 3, dy: 2, ms: 30 })).toBe('unsure');
    expect(readIntent({ dx: -12, dy: 4, ms: 60 })).toBe('sideways');
    expect(readIntent({ dx: 10, dy: 9, ms: 60 })).toBe('other');
    expect(readIntent({ dx: 1, dy: -14, ms: 60 })).toBe('other');
    expect(readIntent({ dx: 30, dy: 0, ms: 600 })).toBe('other');
    expect(readIntent({ dx: 0, dy: 0, ms: 600 })).toBe('other');
  });

  it('starts the page from where the drag was recognised', () => {
    expect(pastSlop(30)).toBe(22);
    expect(pastSlop(-30)).toBe(-22);
    expect(pastSlop(3)).toBe(0);
  });

  it('turns on a long drag or a flick, and not when flicked back', () => {
    const width = 350;
    expect(turnOnRelease({ dx: -200, velocity: 0, width })).toBe(1);
    expect(turnOnRelease({ dx: 200, velocity: 0, width })).toBe(-1);
    expect(turnOnRelease({ dx: -80, velocity: -1, width })).toBe(1);
    expect(turnOnRelease({ dx: -80, velocity: -0.1, width })).toBe(0);
    expect(turnOnRelease({ dx: -34, velocity: -3, width })).toBe(0);
    expect(turnOnRelease({ dx: -200, velocity: 1, width })).toBe(0);
  });

  it('gives less and less past the end', () => {
    expect(resist(100, 350)).toBeLessThan(40);
    expect(resist(-300, 350)).toBe(-resist(300, 350));
    expect(resist(10_000, 350)).toBeLessThan(350);
  });

  it('picks a page up again where the resistance left it', () => {
    for (const offset of [-300, -40, 0, 90, 500]) expect(unresist(resist(offset, 350), 350)).toBeCloseTo(offset);
  });

  it('measures a flick over the last tenth of a second, not the last two events', () => {
    const flick = [{ x: 300, at: 0 }, { x: 260, at: 30 }, { x: 220, at: 60 }, { x: 180, at: 90 }];
    expect(dragVelocity(flick, 95)).toBeCloseTo(-4 / 3);
    expect(dragVelocity([...flick, { x: 181, at: 92 }], 95)).toBeLessThan(-1);
    expect(dragVelocity([...flick, { x: 180, at: 91 }], 95)).toBeLessThan(-1);
    expect(dragVelocity(flick, 250)).toBe(0);
    expect(dragVelocity([{ x: 0, at: 0 }, { x: 60, at: 300 }], 305)).toBeCloseTo(0.2);
    expect(dragVelocity([{ x: 0, at: 0 }, { x: 200, at: 20 }, { x: 200, at: 200 }, { x: 190, at: 230 }], 235)).toBeCloseTo(-1 / 3);
    expect(dragVelocity([{ x: 5, at: 0 }], 1)).toBe(0);
  });
});
