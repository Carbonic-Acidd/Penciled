import { tzOffset } from '../../shared/time';

const MONTH_MS = 30 * 86_400_000;
const NO_PLACE = /^(UTC|GMT|Etc\/.*)$/i;

export function deviceZone(resolved: string | undefined = Intl.DateTimeFormat().resolvedOptions().timeZone): string | null {
  return resolved && !NO_PLACE.test(resolved) ? resolved : null;
}

export function sameClock(a: string, b: string, now: Date): boolean {
  if (a === b) return true;
  return Array.from({ length: 13 }, (_, month) => new Date(now.getTime() + month * MONTH_MS)).every((at) => tzOffset(at, a) === tzOffset(at, b));
}

export function zoneName(zone: string, now: Date): string {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longGeneric' }).formatToParts(now).find((p) => p.type === 'timeZoneName')?.value;
  return !name || name === zone || /^GMT/.test(name) ? zone.split('/').pop()!.replaceAll('_', ' ') : name.replace(/ Time$/, ' time');
}
