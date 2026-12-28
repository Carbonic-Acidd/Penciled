import { completionDate } from '../../../shared/recurrence';
import { supabase } from '../../lib/supabase';
import type { CalendarItem } from './build-items';
import type { Place } from './move-day';

/** Complete or un-complete an item: per meeting for classes, per date for weekly events, whole item otherwise. */
export async function setCompleted(item: CalendarItem, completed: boolean): Promise<void> {
  const completed_at = completed ? new Date().toISOString() : null;
  if (item.type === 'class') {
    // Only the meeting tapped: a class that meets twice a day keeps its other meeting.
    const { error } = completed
      ? await supabase.from('occurrence_completions').insert({ class_id: item.itemId, occurrence_date: item.date, occurrence_time: item.time })
      : await supabase.from('occurrence_completions').delete().eq('class_id', item.itemId).eq('occurrence_date', item.date).eq('occurrence_time', item.time!);
    if (error) throw error;
  } else if (item.event?.repeat === 'weekly') {
    const occurrence_date = completionDate(item.event, item);
    const { error } = completed
      ? await supabase.from('occurrence_completions').insert({ event_id: item.itemId, occurrence_date })
      : await supabase.from('occurrence_completions').delete().eq('event_id', item.itemId).eq('occurrence_date', occurrence_date);
    if (error) throw error;
  } else if (item.type === 'event') {
    const { error } = await supabase.from('events').update({ is_completed: completed, completed_at }).eq('id', item.itemId);
    if (error) throw error;
  } else {
    await setCourseworkCompleted(item.itemId, completed);
  }
}

export async function setCourseworkCompleted(id: string, completed: boolean): Promise<void> {
  const { error } = await supabase.from('coursework').update({ is_completed: completed, completed_at: completed ? new Date().toISOString() : null }).eq('id', id);
  if (error) throw error;
}

/** `edited` is false only when Undo puts an unedited item back, so quick-add Undo stays available. */
export async function moveItem(item: CalendarItem, { start, minutes }: Place, edited = true): Promise<void> {
  const { error } = item.type === 'event'
    ? await supabase.from('events').update({ starts_at: start.toISOString(), duration_minutes: minutes ?? undefined, is_edited: edited }).eq('id', item.itemId)
    : await supabase.from('coursework').update({ due_at: start.toISOString(), duration_minutes: minutes, is_edited: edited }).eq('id', item.itemId);
  if (error) throw error;
}

export async function resizeItem(item: CalendarItem, minutes: number | null, edited: boolean): Promise<void> {
  const { error } = item.type === 'event'
    ? await supabase.from('events').update({ duration_minutes: minutes ?? undefined, is_edited: edited }).eq('id', item.itemId)
    : await supabase.from('coursework').update({ duration_minutes: minutes, is_edited: edited }).eq('id', item.itemId);
  if (error) throw error;
}

/** Quick-add undo: delete an item that was added by quick add and not edited since. */
export async function undoQuickAdd(item: CalendarItem): Promise<void> {
  const table = item.type === 'event' ? 'events' : 'coursework';
  const { error } = await supabase.from(table).delete().eq('id', item.itemId).eq('source', 'quick_add').eq('is_edited', false);
  if (error) throw error;
}

export function canUndoQuickAdd(item: CalendarItem): boolean {
  const row = item.event ?? item.coursework;
  return !!row && row.source === 'quick_add' && !row.is_edited;
}
