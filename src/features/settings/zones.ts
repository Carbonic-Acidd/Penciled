import { formatTime } from '../../lib/format';

const LISTED = Intl.supportedValuesOf('timeZone');
const ZONES = LISTED.includes('UTC') ? LISTED : [...LISTED, 'UTC'];

const OLD_IDS: Record<string, string> = {
  'US/Eastern': 'America/New_York',
  'US/Central': 'America/Chicago',
  'US/Mountain': 'America/Denver',
  'US/Arizona': 'America/Phoenix',
  'US/Pacific': 'America/Los_Angeles',
  'US/Alaska': 'America/Anchorage',
  'US/Hawaii': 'Pacific/Honolulu',
  'Canada/Eastern': 'America/Toronto',
  'Canada/Central': 'America/Winnipeg',
  'Canada/Mountain': 'America/Edmonton',
  'Canada/Pacific': 'America/Vancouver',
};

const MODERN_NAMES: Record<string, string> = { Calcutta: 'Kolkata', Kiev: 'Kyiv', Saigon: 'Ho Chi Minh City', Katmandu: 'Kathmandu', Rangoon: 'Yangon', Godthab: 'Nuuk' };

const BIG_CITIES_WITHOUT_A_ZONE: Record<string, string[]> = {
  'New York': ['Boston', 'Miami', 'Washington DC', 'Philadelphia', 'Atlanta', 'NYC', 'Florida', 'Massachusetts'],
  'Los Angeles': ['San Francisco', 'Seattle', 'San Diego', 'Las Vegas', 'Portland', 'California', 'Washington State'],
  Chicago: ['Dallas', 'Houston', 'Austin', 'Minneapolis', 'Texas'],
  Denver: ['Salt Lake City'],
  Phoenix: ['Arizona'],
  Shanghai: ['Beijing', 'Shenzhen'],
  Kolkata: ['New Delhi', 'Mumbai', 'Bangalore'],
};

const SHORT_NAMES: Record<string, string> = {
  'Eastern Time': 'est edt et',
  'Central Time': 'cst cdt ct',
  'Mountain Time': 'mst mdt mt',
  'Mountain Standard Time': 'mst',
  'Pacific Time': 'pst pdt pt',
  'Alaska Time': 'akst akdt',
  'Hawaii-Aleutian Standard Time': 'hst',
  'Atlantic Time': 'ast adt',
  'India Standard Time': 'ist',
  'United Kingdom Time': 'gmt bst uk england',
  'Central European Time': 'cet cest',
  'Japan Standard Time': 'jst',
  'Coordinated Universal Time': 'utc gmt',
};

const US = ['New York', 'Chicago', 'Denver', 'Phoenix', 'Los Angeles', 'Anchorage', 'Honolulu'];
const FIRST = [...US, 'London', 'Kolkata'];

export type Zone = { id: string; city: string; name: string; includes: string | null };

const fold = (text: string) => text.normalize('NFD').replace(/[\p{M}.]/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function zoneName(id: string, style: 'long' | 'longGeneric') {
  return new Intl.DateTimeFormat('en-US', { timeZone: id, timeZoneName: style }).formatToParts().find((p) => p.type === 'timeZoneName')!.value;
}

function cityOf(id: string) {
  const [, ...path] = id.split('/');
  const last = (path.pop() ?? id).replace(/_/g, ' ');
  const city = MODERN_NAMES[last] ?? last;
  return ['Indiana', 'Kentucky', 'North_Dakota'].includes(path[0]) ? `${city}, ${path[0].replace('_', ' ')}` : city;
}

const placeOf = (id: string) => (ZONES.includes(id) ? id : OLD_IDS[id] ?? new Intl.DateTimeFormat('en-US', { timeZone: id }).resolvedOptions().timeZone);

function read(id: string) {
  try {
    const place = placeOf(id);
    const generic = zoneName(place, 'longGeneric');
    return { city: cityOf(place), name: generic.startsWith('GMT') ? zoneName(place, 'long') : generic };
  } catch {
    return { city: cityOf(id), name: id };
  }
}

const described = new Map<string, { city: string; name: string }>();

export function describeZone(id: string) {
  let zone = described.get(id);
  if (!zone) described.set(id, (zone = read(id)));
  return zone;
}

export function zoneTime(now: Date, id: string) {
  try {
    return formatTime(now, id);
  } catch {
    return '';
  }
}

function idsOf(id: string, city: string) {
  const place = placeOf(id);
  return [id, place, `${place.split('/')[0]}/${city}`, ...Object.keys(OLD_IDS).filter((old) => OLD_IDS[old] === place)].map(fold);
}

const startsWords = (text: string, phrase: string) => phrase.split(' ').every((word) => ` ${text}`.includes(` ${word}`));

function match(id: string, query: string): { zone: Zone; rank: number } | null {
  const { city, name } = describeZone(id);
  const others = BIG_CITIES_WITHOUT_A_ZONE[city] ?? [];
  const phrase = fold(query);
  const bare = fold(city.split(',')[0]);
  const known = fold([bare, name, SHORT_NAMES[name], ...others].join(' '));
  let rank: number;
  if (query.includes('/')) {
    const ids = idsOf(id, city);
    if (!ids.some((other) => other.startsWith(phrase))) return null;
    rank = ids.includes(phrase) ? 0 : 1;
  } else if (phrase.split(' ').every((word) => ` ${known} `.includes(` ${word} `))) rank = 0;
  else if (bare.startsWith(phrase)) rank = 1;
  else if (startsWords(known, phrase)) rank = 2;
  else if (startsWords(`${known} ${fold(`${city} ${id.slice(id.indexOf('/') + 1)}`)}`, phrase)) rank = 3;
  else return null;
  const includes = ` ${fold(city)}`.includes(` ${phrase}`) ? null : others.find((other) => ` ${fold(other)}`.includes(` ${phrase}`)) ?? null;
  return { zone: { id, city, name, includes }, rank };
}

const firstness = (city: string) => (FIRST.includes(city) ? FIRST.indexOf(city) : FIRST.length);

export function findZones(query: string, { current, device }: { current: string; device: string }): Zone[] {
  const mine = describeZone(current).city === describeZone(device).city ? [current] : [current, device];
  const taken = new Set(mine.map((id) => describeZone(id).city));
  const ids = [...mine, ...ZONES.filter((id) => !taken.has(describeZone(id).city))];
  if (!fold(query)) {
    const us = US.flatMap((city) => ids.slice(mine.length).find((id) => describeZone(id).city === city) ?? []);
    return [...mine, ...us].map((id) => ({ id, ...describeZone(id), includes: null }));
  }
  return ids
    .flatMap((id) => match(id, query) ?? [])
    .sort((a, b) => a.rank - b.rank || firstness(a.zone.city) - firstness(b.zone.city) || (a.rank === 1 ? 0 : a.zone.name.length - b.zone.name.length) || a.zone.city.localeCompare(b.zone.city))
    .map(({ zone }) => zone);
}
