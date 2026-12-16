import { describe, expect, it } from 'vitest';
import { colorChoices, learnDefaults } from './learned-defaults.js';

const NY = 'America/New_York';
const ev = (title: string, starts_at: string, duration_minutes = 60, location: string | null = 'Marino', color: string | null = null) => ({ title, starts_at, duration_minutes, location, color });

describe('learnDefaults', () => {
  it('fills location, duration and a consistent time from same-named events', () => {
    const past = [
      ev('Barkada practice', '2026-12-09T01:00:00Z', 90, 'Marino Center', '#ea580c'), // 8pm EST
      ev('barkada practice!', '2026-12-02T01:00:00Z', 90, 'Marino Center'),
      ev('Barkada Practice', '2026-11-25T01:00:00Z', 120, null),
      ev('Something else', '2026-11-25T01:00:00Z', 30, 'Elsewhere'),
    ];
    expect(learnDefaults('Barkada practice', past, NY)).toEqual({ location: 'Marino Center', durationMinutes: 90, time: '20:00', color: '#ea580c' });
  });

  it('keeps the same local time across DST and drops the time when it varies', () => {
    const acrossDst = [ev('Club', '2026-11-04T23:00:00Z'), ev('Club', '2026-10-28T23:00:00Z')]; // same UTC hour: 6pm EST vs 7pm EDT
    expect(learnDefaults('Club', acrossDst, NY).time).toBeUndefined();
    const sameLocal = [ev('Club', '2026-11-05T00:00:00Z'), ev('Club', '2026-10-28T23:00:00Z')]; // 7pm EST, 7pm EDT
    expect(learnDefaults('Club', sameLocal, NY).time).toBe('19:00');
  });

  it('returns nothing for a new name', () => {
    expect(learnDefaults('New thing', [ev('Club', '2026-11-05T00:00:00Z')], NY)).toEqual({});
  });
});

describe('colorChoices', () => {
  it('lists saved colors, then one entry per colored event name (newest first)', () => {
    const past = [
      ev('Barkada practice', '2026-12-09T01:00:00Z', 90, null, '#EA580C'),
      ev('barkada practice', '2026-12-02T01:00:00Z', 90, null, '#000000'),
      ev('No color', '2026-12-01T01:00:00Z'),
    ];
    expect(colorChoices([{ name: 'Parties', hex: '#9333ea' }], past)).toEqual([
      { label: 'Saved color "Parties"', hex: '#9333ea' },
      { label: 'Past event "Barkada practice"', hex: '#ea580c' },
    ]);
  });
});
