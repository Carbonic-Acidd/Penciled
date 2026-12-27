import { useCallback, useState } from 'react';
import { findCached, NOT_SAVED, useCached } from '../../lib/cache';
import { useOnline } from '../../lib/online';
import type { CalendarData } from './build-items';
import { loadRange } from './load-range';
import { coversRange } from './saved-ahead';

/** How many calendar ranges stay saved on the device for offline: the last few looked at. */
const SAVED_RANGES = 3;

/**
 * Loads everything that can appear between the local dates [from, to]. From the shared cache: a range seen before
 * draws at once and refreshes behind it; announced data changes refetch it.
 */
export function useCalendarData(from: string, to: string, tz: string | undefined) {
  const fetch = useCallback(() => loadRange({ from, to, tz: tz! }), [from, to, tz]);
  const { data, error, reload } = useCached(tz ? `calendar:${tz}:${from}:${to}` : null, fetch, { keep: SAVED_RANGES });
  // Moving to a range not loaded yet keeps the last one on screen until it arrives, so the grid doesn't blank.
  const [last, setLast] = useState<CalendarData | null>(null);
  if (data && data !== last) setLast(data);
  const offline = !useOnline() || error === NOT_SAVED;
  if (!tz || !offline) return { data: data ?? last, error, reload, notSaved: false };
  const saved = findCached<CalendarData>((key) => coversRange(key, { tz, from, to }))?.data ?? null;
  return { data: saved, error: null, reload, notSaved: !saved };
}
