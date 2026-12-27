import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from './database.types.js';
import type { DeletedRows } from './quick-add.js';
import { undoChanges, type ItemTable } from './quick-add-undo.js';

type Client = SupabaseClient<Database>;
export type Deletion = { table: ItemTable; id: string; rows: DeletedRows; duplicateReviewIds: string[] };

export async function readDeletion(db: Client, table: ItemTable, id: string): Promise<Deletion | null> {
  const none = { events: [], coursework: [], occurrence_completions: [], review_items: [] };
  if (table === 'events') {
    const [event, marks] = await Promise.all([
      db.from('events').select('*').eq('id', id).maybeSingle().throwOnError(),
      db.from('occurrence_completions').select('*').eq('event_id', id).throwOnError(),
    ]);
    return event.data && { table, id, rows: { ...none, events: [event.data], occurrence_completions: marks.data }, duplicateReviewIds: [] };
  }
  const [work, reviews, duplicates] = await Promise.all([
    db.from('coursework').select('*').eq('id', id).maybeSingle().throwOnError(),
    db.from('review_items').select('*').eq('coursework_id', id).throwOnError(),
    db.from('review_items').select('id').eq('duplicate_of_coursework_id', id).throwOnError(),
  ]);
  return work.data && { table, id, rows: { ...none, coursework: [work.data], review_items: reviews.data }, duplicateReviewIds: duplicates.data.map((r) => r.id) };
}

export async function undoDeletion(db: Client, { id, rows, duplicateReviewIds }: Deletion): Promise<{ message: string } | null> {
  const error = await undoChanges(db, [{ undo: 'restore', rows }]);
  if (error || !duplicateReviewIds.length) return error;
  return (await db.from('review_items').update({ duplicate_of_coursework_id: id }).in('id', duplicateReviewIds)).error;
}

export function deletedText(items: Deletion[]): string {
  const { events: [event], coursework: [work] } = items[items.length - 1].rows;
  const name = event ? `${event.repeat === 'weekly' ? 'every week of ' : ''}${event.title}` : work.title;
  return `Deleted ${name}${items.length > 1 ? ` and ${items.length - 1} more` : ''}`;
}
