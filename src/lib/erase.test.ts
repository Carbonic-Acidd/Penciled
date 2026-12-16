import { afterEach, describe, expect, it, vi } from 'vitest';
import { erase } from './erase';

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
