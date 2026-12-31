import { useCallback, useMemo, useState } from 'react';
import { findCached, NOT_SAVED, useCached } from '../../lib/cache';
import { useOnline } from '../../lib/online';
import type { CalendarData } from './build-items';
import { loadRange } from './load-range';
import { usePlacements, withPlacements } from './placements';
import { coversRange } from './saved-ahead';

/** How many calendar ranges stay saved on the device for offline: the last few looked at. */
const SAVED_RANGES = 3;

/**
 * Loads everything that can appear between the local dates [from, to]. From the shared cache: a range seen before
 * draws at once and refreshes behind it; announced data changes refetch it.
 */
export function useCalendarData(from: string, to: string, tz: string | undefined, { keep = SAVED_RANGES }: { keep?: number } = {}) {
  const fetch = useCallback(() => loadRange({ from, to, tz: tz! }), [from, to, tz]);
  const key = tz ? `calendar:${tz}:${from}:${to}` : null;
  const { data, error, reload } = useCached(key, fetch, { keep });
  // Moving to a range not loaded yet keeps the last one on screen until it arrives, so the grid doesn't blank.
  const [last, setLast] = useState<CalendarData | null>(null);
  if (data && data !== last) setLast(data);
  const offline = !useOnline() || error === NOT_SAVED;
  const saved = tz && offline ? (findCached<CalendarData>((k) => coversRange(k, { tz, from, to }))?.data ?? null) : null;
  const loaded = tz && offline ? saved : (data ?? last);
  const placements = usePlacements();
  const shown = useMemo(() => loaded && withPlacements(loaded, placements), [loaded, placements]);
  if (!tz || !offline) return { data: shown, current: data ? shown : null, isThisRange: !!data, error, reload, notSaved: false };
  return { data: shown, current: shown, isThisRange: !!saved, error: saved ? null : NOT_SAVED, reload, notSaved: !saved };
}
