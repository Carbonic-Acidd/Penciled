import { completionDate } from '../../../shared/recurrence';
import type { Place } from '../../lib/move-work';
import { supabase } from '../../lib/supabase';
import type { DoneChange, DoneTarget } from '../../lib/waiting-marks';
import type { CalendarItem } from './build-items';

export function doneChange(item: CalendarItem, done: boolean): DoneChange {
  return { key: item.key, title: item.title, target: doneTarget(item), done };
}

function doneTarget(item: CalendarItem): DoneTarget {
  if (item.type === 'class') return { kind: 'meeting', classId: item.itemId, date: item.date, time: item.time! };
  if (item.event?.repeat === 'weekly') return { kind: 'weekly', eventId: item.itemId, date: completionDate(item.event, item) };
  if (item.type === 'event') return { kind: 'event', eventId: item.itemId };
  return { kind: 'coursework', courseworkId: item.itemId };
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
