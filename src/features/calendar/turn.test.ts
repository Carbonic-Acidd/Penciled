import { afterEach, describe, expect, it, vi } from 'vitest';
import { clipWhileTurning, playTurn, turnDirection, turnKey, turnMotion } from './turn';

describe('turnKey', () => {
  it('month view changes only with the month, not the selected day', () => {
    expect(turnKey('month', '2026-12-03')).toBe(turnKey('month', '2026-12-28'));
    expect(turnKey('month', '2026-12-03')).not.toBe(turnKey('month', '2027-01-03'));
  });
  it('week view changes with the week, not the day inside it', () => {
    expect(turnKey('week', '2026-12-13')).toBe(turnKey('week', '2026-12-19'));
    expect(turnKey('week', '2026-12-19')).not.toBe(turnKey('week', '2026-12-20'));
  });
  it('semester view changes with the semester’s first day', () => {
    expect(turnKey('semester', '2026-09-09')).toBe('semester|2026-09-09');
  });
  it('day view changes every day', () => {
    expect(turnKey('day', '2026-12-19')).toBe('day|2026-12-19');
  });
});

describe('turnDirection', () => {
  it('does not turn on the first draw or when nothing moved', () => {
    expect(turnDirection(null, turnKey('month', '2026-12-19'))).toBeNull();
    expect(turnDirection(turnKey('month', '2026-12-01'), turnKey('month', '2026-12-19'))).toBeNull();
  });
  it('goes next and back across a year boundary', () => {
    expect(turnDirection(turnKey('month', '2026-12-19'), turnKey('month', '2027-01-19'))).toBe('next');
    expect(turnDirection(turnKey('month', '2027-01-19'), turnKey('month', '2026-12-19'))).toBe('prev');
    expect(turnDirection(turnKey('week', '2026-12-31'), turnKey('week', '2027-01-07'))).toBe('next');
    expect(turnDirection(turnKey('day', '2027-01-01'), turnKey('day', '2026-12-31'))).toBe('prev');
  });
  it('pages between semesters and zooms from a semester into its weeks', () => {
    expect(turnDirection(turnKey('semester', '2026-01-07'), turnKey('semester', '2026-09-09'))).toBe('next');
    expect(turnDirection(turnKey('semester', '2026-09-09'), turnKey('week', '2026-10-04'))).toBe('in');
    expect(turnDirection(turnKey('month', '2026-10-04'), turnKey('semester', '2026-09-09'))).toBe('out');
  });
  it('zooms in toward day and out toward month', () => {
    expect(turnDirection(turnKey('month', '2026-12-19'), turnKey('day', '2026-12-19'))).toBe('in');
    expect(turnDirection(turnKey('month', '2026-12-19'), turnKey('week', '2026-12-19'))).toBe('in');
    expect(turnDirection(turnKey('week', '2026-12-19'), turnKey('day', '2026-12-19'))).toBe('in');
    expect(turnDirection(turnKey('day', '2026-12-19'), turnKey('week', '2026-12-19'))).toBe('out');
    expect(turnDirection(turnKey('week', '2026-12-19'), turnKey('month', '2026-12-19'))).toBe('out');
  });
});

describe('turnMotion', () => {
  const dirs = ['next', 'prev', 'in', 'out'] as const;
  it('ends where the layout puts the element and stays inside the 300ms motion budget', () => {
    for (const d of dirs) {
      const m = turnMotion(d);
      expect(m.body.at(-1)).toEqual({ transform: 'none', opacity: 1 });
      expect(m.title.at(-1)).toEqual({ transform: 'none', opacity: 1 });
      expect(m.duration).toBeLessThan(300);
      expect(m.titleDuration).toBeLessThanOrEqual(m.duration);
    }
  });
  it('comes in from the side you are heading to', () => {
    expect(turnMotion('next').body[0].transform).toBe('translateX(28px)');
    expect(turnMotion('prev').body[0].transform).toBe('translateX(-28px)');
    expect(turnMotion('next').title[0].transform).toBe('translateX(14px)');
    expect(turnMotion('prev').title[0].transform).toBe('translateX(-14px)');
  });
  it('zooming in grows and zooming out shrinks', () => {
    expect(turnMotion('in').body[0].transform).toBe('scale(0.96)');
    expect(turnMotion('out').body[0].transform).toBe('scale(1.04)');
  });
});

describe('playTurn', () => {
  afterEach(() => vi.unstubAllGlobals());
  const el = () => {
    const running: { id: string; cancel: () => void; cancelled?: boolean }[] = [];
    return {
      running,
      getAnimations: () => running.filter((a) => !a.cancelled),
      animate: vi.fn(() => {
        const a = { id: '', cancelled: false, cancel() { this.cancelled = true; } };
        running.push(a);
        return a;
      }),
    };
  };
  it('animates the grid and title, and a second turn replaces the first', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    const grid = el();
    const title = el();
    playTurn([grid as unknown as Element], title as unknown as Element, 'next');
    playTurn([grid as unknown as Element], title as unknown as Element, 'prev');
    expect(grid.animate).toHaveBeenCalledTimes(2);
    expect(grid.running.map((a) => a.cancelled)).toEqual([true, false]);
    expect(title.animate).toHaveBeenCalledTimes(2);
  });
  it('does nothing with reduced motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const grid = el();
    playTurn([grid as unknown as Element], null, 'next');
    expect(grid.animate).not.toHaveBeenCalled();
  });
});

describe('clipWhileTurning', () => {
  it('clips the page until the last turn is over', async () => {
    let running = true;
    const classes = new Set<string>();
    const page = { classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) }, getAnimations: () => (running ? [{ id: 'turn', playState: 'running' }] : []) };
    let done!: () => void;
    const turn = { finished: new Promise<void>((r) => (done = r)) } as unknown as Animation;
    clipWhileTurning(page as unknown as Element, [turn]);
    expect(classes.has('turning')).toBe(true);
    done();
    await new Promise((r) => setTimeout(r));
    expect(classes.has('turning')).toBe(true); // another turn still running
    running = false;
    const next = { finished: Promise.resolve() } as unknown as Animation;
    clipWhileTurning(page as unknown as Element, [next]);
    await new Promise((r) => setTimeout(r));
    expect(classes.has('turning')).toBe(false);
  });
  it('does nothing when nothing played (reduced motion)', async () => {
    const add = vi.fn();
    clipWhileTurning({ classList: { add } } as unknown as Element, []);
    expect(add).not.toHaveBeenCalled();
  });
});
