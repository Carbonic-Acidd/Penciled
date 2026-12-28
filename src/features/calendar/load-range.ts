import { addDays, zonedToUtc } from '../../../shared/time';
import { allRows } from '../../lib/all-rows';
import { supabase } from '../../lib/supabase';
import type { CalendarData } from './build-items';

const LOOKBACK_DAYS = 31;

export async function loadRange({ from, to, tz }: { from: string; to: string; tz: string }): Promise<CalendarData> {
  const start = zonedToUtc(from, '00:00', tz).toISOString();
  const end = zonedToUtc(addDays(to, 1), '00:00', tz).toISOString();
  const lookback = addDays(from, -LOOKBACK_DAYS);
  const eventsFrom = zonedToUtc(lookback, '00:00', tz).toISOString();
  const [classes, events, coursework, completions] = await Promise.all([
    allRows((a, b) => supabase.from('classes').select('*, class_patterns(*)', { count: 'exact' }).lte('start_date', to).gte('end_date', from).order('id').range(a, b)),
    allRows((a, b) => supabase.from('events').select('*', { count: 'exact' }).lt('starts_at', end).or(`repeat.eq.weekly,starts_at.gte.${eventsFrom},duration_minutes.gt.${LOOKBACK_DAYS * 1440}`).order('id').range(a, b)),
    allRows((a, b) => supabase.from('coursework').select('*', { count: 'exact' }).gte('due_at', start).lt('due_at', end).order('id').range(a, b)),
    allRows((a, b) => supabase.from('occurrence_completions').select('*', { count: 'exact' }).gte('occurrence_date', lookback).lte('occurrence_date', addDays(to, 2)).order('id').range(a, b)),
  ]);
  const meeting = new Set(classes.map((c) => c.id));
  const notMeeting = [...new Set(coursework.map((w) => w.class_id))].filter((id) => !meeting.has(id));
  const others = notMeeting.length
    ? await allRows((a, b) => supabase.from('classes').select('*, class_patterns(*)', { count: 'exact' }).in('id', notMeeting).order('id').range(a, b))
    : [];
  return { classes: [...classes, ...others], events, coursework, completions };
}
