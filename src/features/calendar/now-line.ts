export function nowLineIndex(sortedToday: { startsAt: Date }[], now: Date): number | null {
  if (sortedToday.length < 2) return null;
  const upcoming = sortedToday.findIndex((i) => i.startsAt > now);
  return upcoming === -1 ? sortedToday.length : upcoming;
}
