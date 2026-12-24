import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types.js';
import type { QuickAddItem, QuickAddUndo } from './quick-add.js';

export async function undoItem(db: SupabaseClient<Database>, item: QuickAddItem, userId?: string): Promise<{ message: string } | null> {
  const mine = <Q extends { eq: (column: 'user_id', value: string) => Q }>(query: Q): Q => (userId ? query.eq('user_id', userId) : query);
  const table = item.type === 'event' ? 'events' : 'coursework';
  if (item.action === 'add') {
    const { error } = await mine(db.from(table).delete().eq('id', item.id).eq('source', 'quick_add').eq('is_edited', false));
    return error;
  }
  if (!item.perOccurrence) {
    const { error } = await mine(db.from(table).update({ is_completed: false, completed_at: null }).eq('id', item.id));
    return error;
  }
  const completions = db.from('occurrence_completions').delete().eq('occurrence_date', item.date);
  const { error } = item.type === 'class'
    ? await mine(completions.eq('class_id', item.id).in('occurrence_time', item.times ?? []))
    : await mine(completions.eq('event_id', item.id));
  return error;
}

export async function undoItems(db: SupabaseClient<Database>, items: QuickAddItem[], userId?: string): Promise<{ message: string } | null> {
  let first: { message: string } | null = null;
  for (const item of [...items].reverse()) {
    const error = await undoItem(db, item, userId);
    first ??= error;
  }
  return first;
}

export async function undoChanges(db: SupabaseClient<Database>, undo: QuickAddUndo[], userId?: string): Promise<{ message: string } | null> {
  void db;
  void undo;
  void userId;
  throw new Error('not built');
}
