import { z } from 'zod';
import type { Json, Tables } from '../../shared/database.types.js';
import { reviewEditSchemas, type ReviewKind, type ReviewResult } from '../../shared/review.js';
import type { Db } from '../supabase.js';

type Payload = Record<string, Json | undefined>;

/** Write one approved review item to the calendar/class. Returns nothing; throws on failure. */
async function applyItem(db: Db, userId: string, item: Tables<'review_items'>, payload: Payload): Promise<void> {
  const p = payload as Record<string, never>;
  switch (item.kind) {
    case 'coursework_new': {
      const { error } = await db.from('coursework').insert({
        user_id: userId, class_id: p.class_id ?? item.class_id, kind: p.kind, title: p.title, due_at: p.due_at,
        duration_minutes: p.duration_minutes ?? null, details: p.details ?? null, source: item.source,
        is_completed: !!p.is_completed, completed_at: p.is_completed ? new Date().toISOString() : null,
        canvas_assignment_id: p.canvas_assignment_id ?? null, canvas_url: p.canvas_url ?? null,
        canvas_fingerprint: item.source === 'canvas' ? item.fingerprint : null,
      });
      if (error) throw error;
      return;
    }
    case 'coursework_change': {
      const { error } = await db.from('coursework')
        .update({ title: p.title, due_at: p.due_at, kind: p.kind, canvas_url: p.canvas_url ?? undefined, canvas_fingerprint: item.fingerprint })
        .eq('id', item.coursework_id!).eq('user_id', userId);
      if (error) throw error;
      return;
    }
    case 'office_hours': {
      const { error } = await db.from('class_patterns').insert({
        user_id: userId, class_id: item.class_id!, kind: 'office_hours', weekdays: p.weekdays, start_time: p.start_time, end_time: p.end_time, location: p.location ?? null,
      });
      if (error) throw error;
      return;
    }
    case 'teacher_contact': {
      // Only fill what was found; never blank out something the user already entered.
      const changes = Object.fromEntries(['teacher', 'teacher_email', 'teacher_phone'].filter((k) => p[k]).map((k) => [k, p[k]]));
      if (!Object.keys(changes).length) return;
      const { error } = await db.from('classes').update(changes).eq('id', item.class_id!).eq('user_id', userId);
      if (error) throw error;
      return;
    }
    default:
      throw new Error(`Unknown review kind ${item.kind}`);
  }
}

/** Approve (optionally with edits) or reject pending review items owned by `userId`. */
export async function decideReviews(
  db: Db,
  userId: string,
  action: 'approve' | 'reject',
  ids: string[],
  edits: Record<string, Record<string, unknown>> = {},
): Promise<ReviewResult> {
  const result: ReviewResult = { approved: 0, rejected: 0, failed: [] };
  const { data: items, error } = await db.from('review_items').select('*').eq('user_id', userId).eq('status', 'pending').in('id', ids);
  if (error) throw error;
  const decided_at = new Date().toISOString();

  if (action === 'reject') {
    const found = (items ?? []).map((i) => i.id);
    if (found.length) {
      const { error: e } = await db.from('review_items').update({ status: 'rejected', decided_at }).eq('user_id', userId).in('id', found);
      if (e) throw e;
    }
    result.rejected = found.length;
    return result;
  }

  for (const item of items ?? []) {
    try {
      const edit = edits[item.id] ? reviewEditSchemas[item.kind as ReviewKind].parse(edits[item.id]) : {};
      const payload = { ...(item.payload as Payload), ...(edit as Payload) };
      await applyItem(db, userId, item, payload);
      await db.from('review_items').update({ status: 'approved', decided_at, payload }).eq('id', item.id).eq('user_id', userId);
      result.approved++;
    } catch (err) {
      result.failed.push({ id: item.id, error: err instanceof z.ZodError ? z.prettifyError(err) : (err as Error).message });
    }
  }
  return result;
}
