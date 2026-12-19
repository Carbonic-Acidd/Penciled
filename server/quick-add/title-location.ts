/** Loose form for comparing place names: "Nathan's House" and "nathans house" match, and so do "the library" and "library". */
const loose = (s: string) => s.toLowerCase().replace(/['’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/^the /, '');

/**
 * Take a trailing " at/in/@ <place>" off an event title when the place is `location` ("Party at Nathan's house" +
 * "nathans house" → "Party"), so the place shows once, in the location field. Returns the place as the title spelled it
 * (Gemini's cleaned-up casing), or null when the title doesn't end with that place. Never leaves an empty title.
 * `atOnly` skips "in", which also ends names that aren't places ("Office hours in person", "Lecture in Spanish").
 */
export function splitLocation(title: string, location: string | null | undefined, { atOnly = false } = {}): { title: string; location: string } | null {
  const want = location ? loose(location) : '';
  if (!want) return null;
  for (const m of title.matchAll(atOnly ? /\s+(?:at\s+|@\s*)/gi : /\s+(?:at\s+|in\s+|@\s*)/gi)) {
    const tail = title.slice(m.index + m[0].length).replace(/[\s\p{P}]+$/u, '');
    const head = title.slice(0, m.index).replace(/[\s,;:–—-]+$/u, '');
    if (head && loose(tail) === want) return { title: head, location: tail };
  }
  return null;
}
