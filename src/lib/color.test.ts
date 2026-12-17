import { describe, expect, it } from 'vitest';
import { cleanHex, hexToHsv, hsvToHex } from './color';

describe('color', () => {
  it('converts the primaries and grays', () => {
    expect(hsvToHex({ h: 0, s: 1, v: 1 })).toBe('#ff0000');
    expect(hsvToHex({ h: 120, s: 1, v: 1 })).toBe('#00ff00');
    expect(hsvToHex({ h: 240, s: 1, v: 0.5 })).toBe('#000080');
    expect(hsvToHex({ h: 77, s: 0, v: 1 })).toBe('#ffffff');
    expect(hexToHsv('#000000')).toEqual({ h: 0, s: 0, v: 0 });
  });

  it('round-trips real colors', () => {
    for (const hex of ['#2563eb', '#fcd056', '#db2777', '#64748b', '#0891b2']) expect(hsvToHex(hexToHsv(hex))).toBe(hex);
  });

  it('cleans typed hex', () => {
    expect(cleanHex(' #AbC123 ')).toBe('#abc123');
    expect(cleanHex('abc123')).toBe('#abc123');
    expect(cleanHex('#abc')).toBeNull();
    expect(cleanHex('blue')).toBeNull();
  });
});
