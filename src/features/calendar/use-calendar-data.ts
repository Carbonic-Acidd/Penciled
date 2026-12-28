import { useCallback, useState } from 'react';
import { addDays, zonedToUtc } from '../../../shared/time';
import { findCached, NOT_SAVED, read, setCached, useCached } from '../../lib/cache';
import { useOnline } from '../../lib/online';
import { supabase } from '../../lib/supabase';
import { withLength, type CalendarData, type CalendarItem, type Length } from './build-items';
import { placeItem, type Placement } from './move-day';

/** How many calendar ranges stay saved on the device for offline: the last few looked at. */
const SAVED_RANGES = 3;
const LOOKBACK_DAYS = 31;

/**
 * Loads everything that can appear between the local dates [from, to]. From the shared cache: a range seen before
 * draws at once and refreshes behind it; announced data changes refetch it.
 */
export function useCalendarData(from: string, to: string, tz: string | undefined, { keep = SAVED_RANGES }: { keep?: number } = {}) {
  const fetch = useCallback(async (): Promise<CalendarData> => {
    const start = zonedToUtc(from, '00:00', tz!).toISOString();
    const end = zonedToUtc(addDays(to, 1), '00:00', tz!).toISOString();
    const lookback = zonedToUtc(addDays(from, -LOOKBACK_DAYS), '00:00', tz!).toISOString();
    const [classes, events, coursework, completions] = await Promise.all([
      supabase.from('classes').select('*, class_patterns(*)').lte('start_date', to).gte('end_date', from),
      supabase.from('events').select('*').lt('starts_at', end).or(`repeat.eq.weekly,starts_at.gte.${lookback},duration_minutes.gt.${LOOKBACK_DAYS * 1440}`),
      supabase.from('coursework').select('*').gte('due_at', start).lt('due_at', end),
      supabase.from('occurrence_completions').select('*').gte('occurrence_date', addDays(from, -31)).lte('occurrence_date', addDays(to, 2)),
    ]);
    const failed = [classes, events, coursework, completions].find((r) => r.error);
    if (failed?.error) throw new Error(failed.error.message);
    const loaded = new Set(classes.data!.map((c) => c.id));
    const notMeeting = [...new Set(coursework.data!.map((w) => w.class_id))].filter((id) => !loaded.has(id));
    const others = notMeeting.length ? await supabase.from('classes').select('*, class_patterns(*)').in('id', notMeeting) : null;
    if (others?.error) throw new Error(others.error.message);
    return { classes: [...classes.data!, ...(others?.data ?? [])], events: events.data!, coursework: coursework.data!, completions: completions.data! };
  }, [from, to, tz]);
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
  // Offline, a range never saved itself (today's week or day, opened the next morning) draws from a saved range that
  // covers it: the month around it has every item the week needs.
  const offline = !useOnline();
  const covering = !data && (offline || error === NOT_SAVED)
    ? findCached<CalendarData>((k) => {
      const [group, zone, f, t] = k.split(':');
      return group === 'calendar' && zone === tz && f <= from && t >= to;
    })
    : undefined;
  const current = data ?? covering ?? null;
  return { data: current ?? last, current, isThisRange: !!current, error: covering ? null : error, reload, place, showLength };
}
