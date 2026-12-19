import { describe, expect, it } from 'vitest';
import { boxTransform, DEFAULT_SHEET_ORIGIN, nearest, onScreen, sheetOriginVariant, zoomOrigin } from './sheet-origin';

const store = (initial: Record<string, string> = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  };
};

describe('sheetOriginVariant', () => {
  it('uses the default with nothing asked or kept', () => {
    expect(sheetOriginVariant('', store())).toBe(DEFAULT_SHEET_ORIGIN);
    expect(DEFAULT_SHEET_ORIGIN).toBe('grow');
  });

  it('?sheet= picks a style and remembers it on the device', () => {
    const s = store();
    expect(sheetOriginVariant('?sheet=edge', s)).toBe('edge');
    expect(sheetOriginVariant('', s)).toBe('edge');
    expect(sheetOriginVariant('?view=week&sheet=zoom', s)).toBe('zoom');
    expect(sheetOriginVariant('', s)).toBe('zoom');
  });

  it('an empty or unknown ?sheet= forgets the choice', () => {
    const s = store({ 'penciled:sheet-origin': 'zoom' });
    expect(sheetOriginVariant('?sheet=', s)).toBe(DEFAULT_SHEET_ORIGIN);
    expect(s.data.size).toBe(0);
    s.setItem('penciled:sheet-origin', 'edge');
    expect(sheetOriginVariant('?sheet=spin', s)).toBe(DEFAULT_SHEET_ORIGIN);
    expect(sheetOriginVariant('', s)).toBe(DEFAULT_SHEET_ORIGIN);
  });

  it('ignores a stale stored value, and works with no or blocked storage', () => {
    expect(sheetOriginVariant('', store({ 'penciled:sheet-origin': 'bounce' }))).toBe(DEFAULT_SHEET_ORIGIN);
    expect(sheetOriginVariant('?sheet=edge', null)).toBe('edge');
    const blocked = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); }, removeItem: () => { throw new Error('denied'); } };
    expect(sheetOriginVariant('', blocked)).toBe(DEFAULT_SHEET_ORIGIN);
    expect(sheetOriginVariant('?sheet=zoom', blocked)).toBe('zoom');
  });
});

describe('boxTransform', () => {
  it('lays the sheet over the item: moved to its corner, scaled to its size', () => {
    const chip = { left: 100, top: 200, width: 120, height: 20 };
    const sheet = { left: 0, top: 400, width: 390, height: 400 };
    expect(boxTransform(chip, sheet)).toBe('translate(100px, -200px) scale(0.3077, 0.05)');
  });

  it('is the identity for the same box, and never scales to zero', () => {
    const b = { left: 10, top: 20, width: 300, height: 200 };
    expect(boxTransform(b, b)).toBe('translate(0px, 0px) scale(1, 1)');
    expect(boxTransform({ ...b, width: 0, height: 0 }, b)).toContain('scale(0.01, 0.01)');
  });
});

describe('zoomOrigin', () => {
  it('is the item center in the sheet’s own coordinates, even outside its box', () => {
    const sheet = { left: 400, top: 200, width: 520, height: 400 };
    expect(zoomOrigin({ left: 100, top: 100, width: 100, height: 20 }, sheet)).toBe('-250px -90px');
    expect(zoomOrigin({ left: 600, top: 300, width: 40, height: 40 }, sheet)).toBe('220px 120px');
  });
});

describe('onScreen', () => {
  const w = 390;
  const h = 844;
  it('is true for an item in view', () => expect(onScreen({ left: 20, top: 300, width: 100, height: 24 }, w, h)).toBe(true));
  it('is false when scrolled off the top or bottom, or under the tab bar', () => {
    expect(onScreen({ left: 20, top: -40, width: 100, height: 24 }, w, h)).toBe(false);
    expect(onScreen({ left: 20, top: 900, width: 100, height: 24 }, w, h)).toBe(false);
    expect(onScreen({ left: 20, top: 800, width: 100, height: 24 }, w, h, 60)).toBe(false);
    // No tab bar (laptop): an item at the very bottom still counts.
    expect(onScreen({ left: 20, top: 800, width: 100, height: 24 }, w, h)).toBe(true);
  });
  it('is false for a hidden (zero-size) element', () => expect(onScreen({ left: 20, top: 300, width: 0, height: 0 }, w, h)).toBe(false));
  it('is true when partly on screen', () => expect(onScreen({ left: 20, top: -10, width: 100, height: 30 }, w, h)).toBe(true));
});

describe('nearest', () => {
  it('picks the element of the item closest to where the tapped one was', () => {
    const was = { left: 100, top: 300, width: 80, height: 40 };
    const boxes = [
      { el: 'monday', box: { left: 50, top: 300, width: 80, height: 40 } },
      { el: 'wednesday', box: { left: 101, top: 302, width: 80, height: 40 } },
      { el: 'friday', box: { left: 250, top: 300, width: 80, height: 40 } },
    ];
    expect(nearest(boxes, was)).toBe('wednesday');
    expect(nearest([], was)).toBeUndefined();
  });
});
