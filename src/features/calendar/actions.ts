import { supabase } from '../../lib/supabase';
import type { CalendarItem } from './build-items';

/** Complete or un-complete an item: per date for classes and weekly events, whole item otherwise. */
export async function setCompleted(item: CalendarItem, completed: boolean): Promise<void> {
  const completed_at = completed ? new Date().toISOString() : null;
  const perDate = item.type === 'class' || item.event?.repeat === 'weekly';
  if (perDate) {
    const column = item.type === 'class' ? 'class_id' : 'event_id';
    const row = item.type === 'class' ? { class_id: item.itemId } : { event_id: item.itemId };
    const { error } = completed
      ? await supabase.from('occurrence_completions').insert({ ...row, occurrence_date: item.date })
      : await supabase.from('occurrence_completions').delete().eq(column, item.itemId).eq('occurrence_date', item.date);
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

/** Reschedule a one-off event (its duration is kept) or a coursework item to start/be due at `start`. */
/** `edited` is false only when Undo puts an unedited item back, so quick-add Undo stays available. */
export async function moveItem(item: CalendarItem, start: Date, edited = true): Promise<void> {
  const { error } = item.type === 'event'
    ? await supabase.from('events').update({ starts_at: start.toISOString(), is_edited: edited }).eq('id', item.itemId)
    : await supabase.from('coursework').update({ due_at: start.toISOString(), is_edited: edited }).eq('id', item.itemId);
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
