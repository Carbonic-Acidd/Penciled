import { utcToZoned } from '../../shared/time.js';

export type PastEvent = { title: string; starts_at: string; duration_minutes: number; location: string | null; color: string | null };
export type Learned = { location?: string; durationMinutes?: number; time?: string; color?: string };
export type ColorChoice = { label: string; hex: string };

export function normalizeTitle(title: string): string {
  return title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

function mostCommon<T>(values: T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
  let best: T | undefined;
  let bestCount = 0;
  for (const [v, c] of counts) if (c > bestCount) [best, bestCount] = [v, c];
  return best;
}

/** Colors Gemini may pick from: saved colors by name, then up to 30 recent distinct event names that have a color. */
export function colorChoices(saved: { name: string; hex: string }[], past: PastEvent[]): ColorChoice[] {
  const seen = new Set<string>();
  const events = past.filter((e) => {
    const key = normalizeTitle(e.title);
    if (!e.color || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [
    ...saved.map((c) => ({ label: `Saved color "${c.name}"`, hex: c.hex.toLowerCase() })),
    ...events.slice(0, 30).map((e) => ({ label: `Past event "${e.title}"`, hex: e.color!.toLowerCase() })),
  ];
}

/**
 * Defaults from the user's past events with the same normalized name: most common location,
 * duration and color, and the start time only if every past event used the same one.
 * `past` should be newest first.
 */
export function learnDefaults(title: string, past: PastEvent[], tz: string): Learned {
  const key = normalizeTitle(title);
  const matches = past.filter((e) => normalizeTitle(e.title) === key).slice(0, 10);
  if (!matches.length) return {};
  const times = new Set(matches.map((e) => utcToZoned(new Date(e.starts_at), tz).time));
  return {
    location: mostCommon(matches.map((e) => e.location).filter((l): l is string => !!l)),
    durationMinutes: mostCommon(matches.map((e) => e.duration_minutes)),
    color: mostCommon(matches.map((e) => e.color).filter((c): c is string => !!c)),
    time: times.size === 1 ? [...times][0] : undefined,
  };
}
