import { formatTime } from '../../lib/format';

const LISTED = Intl.supportedValuesOf('timeZone');

const MODERN_NAMES: Record<string, string> = { Calcutta: 'Kolkata', Kiev: 'Kyiv', Saigon: 'Ho Chi Minh City', Katmandu: 'Kathmandu', Rangoon: 'Yangon', Godthab: 'Nuuk' };

const BIG_CITIES_WITHOUT_A_ZONE: Record<string, string[]> = {
  'New York': ['Boston', 'Miami', 'Washington DC', 'Philadelphia', 'Atlanta', 'NYC'],
  'Los Angeles': ['San Francisco', 'Seattle', 'San Diego', 'Las Vegas'],
  Chicago: ['Dallas', 'Houston', 'Austin', 'Minneapolis'],
  Denver: ['Salt Lake City'],
  Shanghai: ['Beijing', 'Shenzhen'],
  Kolkata: ['Delhi', 'Mumbai', 'Bangalore'],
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
};

const US = ['New York', 'Chicago', 'Denver', 'Phoenix', 'Los Angeles', 'Anchorage', 'Honolulu'];
const FIRST = [...US, 'London'];

export type Zone = { id: string; city: string; name: string; includes: string | null };

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

function zoneName(id: string, style: 'long' | 'longGeneric') {
  return new Intl.DateTimeFormat('en-US', { timeZone: id, timeZoneName: style }).formatToParts().find((p) => p.type === 'timeZoneName')!.value;
}

function cityOf(id: string) {
  const [, ...path] = id.split('/');
  const last = (path.pop() ?? id).replace(/_/g, ' ');
  const city = MODERN_NAMES[last] ?? last;
  return ['Indiana', 'Kentucky', 'North_Dakota'].includes(path[0]) ? `${city}, ${path[0].replace('_', ' ')}` : city;
}

function read(id: string) {
  try {
    const place = LISTED.includes(id) ? id : new Intl.DateTimeFormat('en-US', { timeZone: id }).resolvedOptions().timeZone;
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

function match(id: string, phrase: string): { zone: Zone; rank: number } | null {
  const { city, name } = describeZone(id);
  const others = BIG_CITIES_WITHOUT_A_ZONE[city] ?? [];
  const text = ` ${fold([city, id.slice(id.indexOf('/') + 1), name, SHORT_NAMES[name], ...others].join(' '))}`;
  if (!phrase.split(' ').every((word) => text.includes(` ${word}`))) return null;
  const inCity = ` ${fold(city)}`.includes(` ${phrase}`);
  const includes = inCity ? null : others.find((other) => ` ${fold(other)}`.includes(` ${phrase}`)) ?? null;
  const rank = fold(city).startsWith(phrase) ? 0 : includes ? 1 : 2;
  return { zone: { id, city, name, includes }, rank };
}

const firstness = (city: string) => (FIRST.includes(city) ? FIRST.indexOf(city) : FIRST.length);

export function findZones(query: string, { current, device }: { current: string; device: string }): Zone[] {
  const mine = [...new Set([current, device])];
  const taken = new Set(mine.map((id) => describeZone(id).city));
  const ids = [...mine, ...LISTED.filter((id) => !taken.has(describeZone(id).city))];
  const phrase = fold(query);
  if (!phrase) {
    const us = US.flatMap((city) => ids.slice(mine.length).find((id) => describeZone(id).city === city) ?? []);
    return [...mine, ...us].map((id) => ({ id, ...describeZone(id), includes: null }));
  }
  return ids
    .flatMap((id) => match(id, phrase) ?? [])
    .sort((a, b) => a.rank - b.rank || firstness(a.zone.city) - firstness(b.zone.city) || (a.rank === 2 ? a.zone.name.length - b.zone.name.length : 0) || a.zone.city.localeCompare(b.zone.city))
    .map(({ zone }) => zone);
}
