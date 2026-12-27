import { utcToZoned, wholeDays } from '../../shared/time.js';

export type PastEvent = { title: string; starts_at: string; duration_minutes: number; location: string | null; color: string | null };
export type Learned = { location?: string; durationMinutes?: number; time?: string; color?: string };
/** A color quick add may pick: a saved color (the user's own category, by name) or a past event's color (by its title). */
export type ColorChoice = { source: 'saved' | 'event'; name: string; hex: string };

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

/**
 * Colors Gemini may pick from, each by a distinct name: saved colors, then up to 30 recent distinct event names that
 * have a color (an event named like a saved color is left out: the saved color already answers to that name).
 */
export function colorChoices(saved: { name: string; hex: string }[], past: PastEvent[]): ColorChoice[] {
  // One line each in the prompt, and never an empty enum value (Gemini would reject the schema).
  const oneLine = (name: string) => name.replace(/\s+/g, ' ').trim();
  const named = saved.filter((c) => normalizeTitle(c.name));
  const seen = new Set(named.map((c) => normalizeTitle(c.name)));
  const events = past.filter((e) => {
    const key = normalizeTitle(e.title);
    if (!e.color || !key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [
    ...named.map((c) => ({ source: 'saved' as const, name: oneLine(c.name), hex: c.hex.toLowerCase() })),
    ...events.slice(0, 30).map((e) => ({ source: 'event' as const, name: oneLine(e.title), hex: e.color!.toLowerCase() })),
  ];
}

/** "parties" → parties, partie, parti, party: enough to match a plural or singular saved color name. */
function forms(word: string): string[] {
  const out = [word];
  if (word.endsWith('ies')) out.push(`${word.slice(0, -3)}y`);
  if (word.endsWith('es')) out.push(word.slice(0, -2));
  if (word.endsWith('s') && !word.endsWith('ss')) out.push(word.slice(0, -1));
  return out;
}

/**
 * Without Gemini: the saved color whose name's words all appear in the title, plural or singular ("Party at Nate's"
 * → "Parties", "Club meeting" → "Clubs"). Words under 3 letters don't count, so a name like "A" matches nothing.
 * Matching by meaning ("rock climbing" → "Exercise") is Gemini's job.
 */
export function matchSavedColor(title: string, saved: { name: string; hex: string }[]): string | undefined {
  const words = new Set(normalizeTitle(title).split(' ').flatMap(forms));
  const hit = saved.find((c) => {
    const name = normalizeTitle(c.name).split(' ').filter((w) => w.length >= 3);
    return name.length > 0 && name.every((w) => forms(w).some((f) => words.has(f)));
  });
  return hit?.hex.toLowerCase();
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
  const timed = matches.filter((e) => {
    const start = new Date(e.starts_at);
    return !wholeDays(start, new Date(start.getTime() + e.duration_minutes * 60_000), tz);
  });
  const times = new Set(timed.map((e) => utcToZoned(new Date(e.starts_at), tz).time));
  return {
    location: mostCommon(matches.map((e) => e.location).filter((l): l is string => !!l)),
    durationMinutes: mostCommon(timed.map((e) => e.duration_minutes)),
    color: mostCommon(matches.map((e) => e.color).filter((c): c is string => !!c)),
    time: times.size === 1 ? [...times][0] : undefined,
  };
}
