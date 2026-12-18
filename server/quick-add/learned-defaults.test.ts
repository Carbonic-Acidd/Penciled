import { describe, expect, it } from 'vitest';
import { colorChoices, learnDefaults, matchSavedColor } from './learned-defaults.js';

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
      { source: 'saved', name: 'Parties', hex: '#9333ea' },
      { source: 'event', name: 'Barkada practice', hex: '#ea580c' },
    ]);
  });

  it('offers no empty names and keeps each name on one line', () => {
    const past = [ev('  ', '2026-12-09T01:00:00Z', 90, null, '#000000')];
    expect(colorChoices([{ name: ' ', hex: '#111111' }, { name: 'Late\nnight', hex: '#222222' }], past)).toEqual([{ source: 'saved', name: 'Late night', hex: '#222222' }]);
  });

  it('leaves out an event named like a saved color, so every name answers to one color', () => {
    const past = [ev('parties', '2026-12-09T01:00:00Z', 90, null, '#000000')];
    expect(colorChoices([{ name: 'Parties', hex: '#9333ea' }], past)).toEqual([{ source: 'saved', name: 'Parties', hex: '#9333ea' }]);
  });
});

describe('matchSavedColor (no Gemini)', () => {
  const saved = [{ name: 'Parties', hex: '#9333EA' }, { name: 'Clubs', hex: '#7c3aed' }, { name: 'Dance class', hex: '#db2777' }];
  it('matches a saved color named in the title, plural or singular', () => {
    expect(matchSavedColor('Party at Nate’s house', saved)).toBe('#9333ea');
    expect(matchSavedColor('Chess club meeting', saved)).toBe('#7c3aed');
    expect(matchSavedColor('Dance classes', saved)).toBe('#db2777');
  });
  it('needs every word of the name and leaves the rest alone', () => {
    expect(matchSavedColor('Dance practice', saved)).toBeUndefined();
    expect(matchSavedColor('Dentist', saved)).toBeUndefined();
    expect(matchSavedColor('Dentist', [])).toBeUndefined();
    expect(matchSavedColor('Lunch with me', [{ name: 'Me', hex: '#000000' }])).toBeUndefined();
  });
});
