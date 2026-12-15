import { useCallback, useEffect, useState } from 'react';
import { addDays, zonedToUtc } from '../../../shared/time';
import { useDataChanged } from '../../lib/data-events';
import { supabase } from '../../lib/supabase';
import type { CalendarData } from './build-items';

/** Loads everything that can appear between the local dates [from, to]. */
export function useCalendarData(from: string, to: string, tz: string | undefined) {
  const [data, setData] = useState<CalendarData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  useDataChanged(reload);

  useEffect(() => {
    if (!tz) return;
    let cancelled = false;
    const start = zonedToUtc(from, '00:00', tz).toISOString();
    const end = zonedToUtc(addDays(to, 1), '00:00', tz).toISOString();
    // shortcut: one-off events are fetched from 31 days before the range to catch long multi-day events; fine at student scale.
    const lookback = zonedToUtc(addDays(from, -31), '00:00', tz).toISOString();
    (async () => {
      const [classes, events, coursework, completions] = await Promise.all([
        supabase.from('classes').select('*, class_patterns(*)').lte('start_date', to).gte('end_date', from),
        supabase.from('events').select('*').lt('starts_at', end).or(`repeat.eq.weekly,starts_at.gte.${lookback}`),
        supabase.from('coursework').select('*').gte('due_at', start).lt('due_at', end),
        supabase.from('occurrence_completions').select('*').gte('occurrence_date', from).lte('occurrence_date', to),
      ]);
      if (cancelled) return;
      const failed = [classes, events, coursework, completions].find((r) => r.error);
      if (failed?.error) return setError(failed.error.message);
      setError(null);
      setData({ classes: classes.data!, events: events.data!, coursework: coursework.data!, completions: completions.data! });
    })();
    return () => {
      cancelled = true;
    };
  }, [from, to, tz, version]);

  return { data, error, reload };
}
