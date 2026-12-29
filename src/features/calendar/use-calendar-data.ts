import { useCallback, useState } from 'react';
import { findCached, NOT_SAVED, read, setCached, useCached } from '../../lib/cache';
import { useOnline } from '../../lib/online';
import { withLength, type CalendarData, type CalendarItem, type Length } from './build-items';
import { loadRange } from './load-range';
import { placeItem, type Placement } from './move-day';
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
  const place = (item: CalendarItem, to: Placement) => {
    const shown = key && read<CalendarData>(key).data;
    if (shown) setCached(key, () => placeItem(shown, item, to));
  };
  const showLength = (item: CalendarItem, to: Length) => {
    const shown = key && read<CalendarData>(key).data;
    if (shown) setCached(key, () => withLength(shown, item, to));
  };
  // Moving to a range not loaded yet keeps the last one on screen until it arrives, so the grid doesn't blank.
  const [last, setLast] = useState<CalendarData | null>(null);
  if (data && data !== last) setLast(data);
  const offline = !useOnline() || error === NOT_SAVED;
  if (!tz || !offline) return { data: data ?? last, current: data ?? null, isThisRange: !!data, error, reload, place, showLength, notSaved: false };
  const saved = findCached<CalendarData>((k) => coversRange(k, { tz, from, to }))?.data ?? null;
  return { data: saved, current: saved, isThisRange: !!saved, error: saved ? null : NOT_SAVED, reload, place, showLength, notSaved: !saved };
}
