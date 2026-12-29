import { describe, expect, it } from 'vitest';
import { deviceZone, sameClock, zoneName } from './device-zone';

const JAN = new Date('2027-01-15T12:00:00Z');
const JUL = new Date('2027-07-15T12:00:00Z');

describe('the zone this device is in', () => {
  it('is unknown when the browser hides it behind UTC', () => {
    for (const hidden of ['UTC', 'Etc/UTC', 'Etc/Unknown', 'GMT', '']) expect(deviceZone(hidden)).toBeNull();
    expect(deviceZone('America/Los_Angeles')).toBe('America/Los_Angeles');
  });
});

describe('two zones with the same clock', () => {
  it('are one zone under two names', () => {
    expect(sameClock('America/New_York', 'America/Detroit', JAN)).toBe(true);
    expect(sameClock('Asia/Calcutta', 'Asia/Kolkata', JAN)).toBe(true);
  });
  it('differ when only one of them changes its clocks, whatever the season', () => {
    expect(sameClock('America/Denver', 'America/Phoenix', JAN)).toBe(false);
    expect(sameClock('America/Denver', 'America/Phoenix', JUL)).toBe(false);
    expect(sameClock('America/New_York', 'America/Los_Angeles', JAN)).toBe(false);
  });
});

describe('what a zone is called', () => {
  it('uses the name people say, the same all year', () => {
    expect(zoneName('America/Los_Angeles', JAN)).toBe('Pacific time');
    expect(zoneName('America/Los_Angeles', JUL)).toBe('Pacific time');
  });
  it('falls back to the city', () => {
    expect(zoneName('America/Argentina/Buenos_Aires', JAN)).not.toMatch(/[/_]|GMT/);
  });
});
