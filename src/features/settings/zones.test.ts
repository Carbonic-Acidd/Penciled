import { describe, expect, test, vi } from 'vitest';
import { describeZone, findZones, zoneTime } from './zones';

const find = (query: string, current = 'America/New_York', device = current) => findZones(query, { current, device });
const first = (query: string) => find(query)[0];
const WINTER = new Date('2026-01-15T12:52:00Z');
const SUMMER = new Date('2026-07-15T12:52:00Z');

describe('describeZone', () => {
  test('says a zone as a city and a plain zone name', () => {
    expect(describeZone('America/New_York')).toEqual({ city: 'New York', name: 'Eastern Time' });
    expect(describeZone('America/Argentina/Buenos_Aires').city).toBe('Buenos Aires');
    expect(describeZone('America/Indiana/Knox').city).toBe('Knox, Indiana');
    expect(describeZone('Asia/Calcutta')).toEqual({ city: 'Kolkata', name: 'India Standard Time' });
    expect(describeZone('UTC')).toEqual({ city: 'UTC', name: 'Coordinated Universal Time' });
  });

  test('names a saved alias after the place it stands for', () => {
    expect(describeZone('US/Eastern')).toEqual({ city: 'New York', name: 'Eastern Time' });
    expect(describeZone('Asia/Kolkata').city).toBe('Kolkata');
  });

  test('keeps an id it cannot read instead of throwing', () => {
    expect(describeZone('Nowhere/Town')).toEqual({ city: 'Town', name: 'Nowhere/Town' });
    expect(zoneTime(WINTER, 'Nowhere/Town')).toBe('');
  });
});

test('names an old US id without the browser resolving it', async () => {
  const Real = Intl.DateTimeFormat;
  vi.spyOn(Intl, 'DateTimeFormat').mockImplementation(function (locale, options) {
    const format = new Real(locale, options);
    const asGiven = { ...format.resolvedOptions(), timeZone: options?.timeZone ?? 'UTC' };
    format.resolvedOptions = () => asGiven;
    return format;
  } as typeof Intl.DateTimeFormat);
  vi.resetModules();
  const fresh = await import('./zones');
  expect(fresh.describeZone('US/Eastern')).toEqual({ city: 'New York', name: 'Eastern Time' });
  expect(fresh.describeZone('US/Pacific').city).toBe('Los Angeles');
  vi.restoreAllMocks();
});

test('the clock follows each zone through daylight saving and half hours', () => {
  expect(zoneTime(WINTER, 'America/New_York')).toBe('7:52am');
  expect(zoneTime(SUMMER, 'America/New_York')).toBe('8:52am');
  expect(zoneTime(WINTER, 'Asia/Calcutta')).toBe('6:22pm');
  expect(zoneTime(SUMMER, 'Asia/Calcutta')).toBe('6:22pm');
});

describe('findZones', () => {
  test.each([
    ['new york', 'America/New_York'],
    ['new_york', 'America/New_York'],
    ['eastern', 'America/New_York'],
    ['EST', 'America/New_York'],
    ['pacific', 'America/Los_Angeles'],
    ['london', 'Europe/London'],
    ['central', 'America/Chicago'],
    ['boston', 'America/New_York'],
    ['san francisco', 'America/Los_Angeles'],
    ['beijing', 'Asia/Shanghai'],
    ['delhi', 'Asia/Calcutta'],
    ['kolkata', 'Asia/Calcutta'],
    ['calcutta', 'Asia/Calcutta'],
    ['São Paulo', 'America/Sao_Paulo'],
  ])('%s finds %s first', (query, id) => {
    expect(first(query).id).toBe(id);
  });

  test.each([
    ['eastern', 'America/New_York'],
    ['est', 'America/New_York'],
    ['pst', 'America/Los_Angeles'],
    ['central', 'America/Chicago'],
    ['india', 'Asia/Calcutta'],
    ['ist', 'Asia/Calcutta'],
    ['utc', 'UTC'],
    ['london', 'Europe/London'],
    ['new york', 'America/New_York'],
    ['boston', 'America/New_York'],
    ['new delhi', 'Asia/Calcutta'],
    ['arizona', 'America/Phoenix'],
    ['texas', 'America/Chicago'],
    ['florida', 'America/New_York'],
    ['california', 'America/Los_Angeles'],
    ['massachusetts', 'America/New_York'],
    ['portland', 'America/Los_Angeles'],
    ['washington', 'America/New_York'],
    ['washington, d.c.', 'America/New_York'],
    ['d.c.', 'America/New_York'],
    ['us/eastern', 'America/New_York'],
    ['america/new_york', 'America/New_York'],
    ['asia/kolkata', 'Asia/Calcutta'],
    ['istanbul', 'Europe/Istanbul'],
    ['indiana', 'America/Indianapolis'],
  ])('%s puts %s at the top', (query, id) => {
    expect(first(query)?.id).toBe(id);
  });

  test('keeps Kolkata near the top while india is half typed', () => {
    expect(find('indi').slice(0, 3).map((z) => z.city)).toContain('Kolkata');
  });

  test('shows one place once when the saved and device ids differ', () => {
    for (const [current, device] of [['US/Eastern', 'America/New_York'], ['Asia/Calcutta', 'Asia/Kolkata'], ['America/New_York', 'US/Eastern']]) {
      const { city } = describeZone(current);
      expect(find('', current, device).filter((z) => z.city === city).map((z) => z.id)).toEqual([current]);
      expect(find(city, current, device).filter((z) => z.city === city).map((z) => z.id)).toEqual([current]);
    }
  });

  test('says which big city matched when the zone is named after another', () => {
    expect(first('bost')).toMatchObject({ city: 'New York', includes: 'Boston' });
    expect(first('new york').includes).toBeNull();
  });

  test('keeps the zones called just Eastern Time ahead of the European and Australian ones', () => {
    const names = find('eastern').map((z) => z.name);
    expect(names.lastIndexOf('Eastern Time')).toBeLessThan(names.findIndex((name) => name !== 'Eastern Time'));
  });

  test('does not take the ocean in an id for Pacific Time', () => {
    const found = find('pacific');
    expect(found.filter((z) => !z.name.includes('Pacific'))).toEqual([]);
    expect(found.map((z) => z.city)).toContain('Vancouver');
  });

  test('finds nothing for nonsense', () => {
    expect(find('zzzz')).toEqual([]);
  });

  test('suggests the current zone, the device, then the US before any typing', () => {
    expect(find('', 'Asia/Tokyo', 'Europe/Paris').map((z) => z.city)).toEqual(['Tokyo', 'Paris', 'New York', 'Chicago', 'Denver', 'Phoenix', 'Los Angeles', 'Anchorage', 'Honolulu']);
    expect(find('').map((z) => z.city).slice(0, 2)).toEqual(['New York', 'Chicago']);
  });

  test('offers a saved alias under its own id, once', () => {
    for (const saved of ['US/Eastern', 'Asia/Kolkata']) {
      const city = describeZone(saved).city;
      expect(find(city, saved).filter((z) => z.city === city).map((z) => z.id)).toEqual([saved]);
      expect(find('', saved)[0].id).toBe(saved);
    }
  });
});
