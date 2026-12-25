import { z } from 'zod';
import { doneOnApprove, isTest } from '../../shared/coursework.js';
import type { Json, Tables } from '../../shared/database.types.js';
import { importKeepsTime, snapToMeeting, timeChanged } from '../../shared/replace-class.js';
import { reviewEditSchemas, type ReviewKind, type ReviewResult } from '../../shared/review.js';
import type { Db } from '../supabase.js';

type Payload = Record<string, Json | undefined>;

/**
 * Where an approved exam or quiz goes: the class meeting it falls on (shared/replace-class.ts). A time the user moved
 * while reviewing, or one the syllabus stated, stays when it's outside class; Canvas's due time never does.
 * `old`: the stored item a Canvas change updates; if it sat in a class slot and the change moves it off one, the
 * slot's length goes too. Null when the time and length stay as given.
 */
async function placeInClass(
  db: Db, userId: string, item: Tables<'review_items'>, p: Record<string, never>, editedDue: unknown,
  old?: { kind: string; due_at: string; duration_minutes: number | null },
): Promise<{ due_at: string; duration_minutes: number | null } | null> {
  if (!isTest(p.kind)) return null;
  const classId: string | null = p.class_id ?? item.class_id;
  if (!classId) return null;
  const [{ data: profile, error: e1 }, { data: row, error: e2 }] = await Promise.all([
    db.from('profiles').select('timezone').eq('user_id', userId).single(),
    db.from('classes').select('id, start_date, end_date, class_patterns(id, kind, weekdays, start_time, end_time, location)').eq('id', classId).eq('user_id', userId).maybeSingle(),
  ]);
  if (e1 || e2) throw e1 ?? e2;
  if (!row) return null;
  const tz = profile.timezone;
  const cls = { ...row, patterns: row.class_patterns };
  const keepTime = timeChanged((item.payload as Payload).due_at, editedDue, tz) || importKeepsTime(item.source, p, tz);
  const slot = snapToMeeting({ kind: p.kind, due_at: p.due_at, duration_minutes: p.duration_minutes ?? null }, cls, tz, keepTime);
  if (slot) return slot;
  const wasSlot = old && snapToMeeting(old, cls, tz, true);
  if (old && wasSlot && Date.parse(wasSlot.due_at) === Date.parse(old.due_at) && wasSlot.duration_minutes === old.duration_minutes) {
    return { due_at: p.due_at, duration_minutes: null };
  }
  return null;
}

/** Write one approved review item to the calendar/class. Returns what undo needs to reverse it; throws on failure. */
async function applyItem(db: Db, userId: string, item: Tables<'review_items'>, payload: Payload, editedDue?: unknown): Promise<Payload> {
  const p = payload as Record<string, never>;
  switch (item.kind) {
    case 'coursework_new': {
      const slot = await placeInClass(db, userId, item, p, editedDue);
      const { data, error } = await db.from('coursework').insert({
        user_id: userId, class_id: p.class_id ?? item.class_id, kind: p.kind, title: p.title, due_at: slot?.due_at ?? p.due_at,
        duration_minutes: slot ? slot.duration_minutes : (p.duration_minutes ?? null), details: p.details ?? null, source: item.source,
        is_completed: doneOnApprove(p), completed_at: doneOnApprove(p) ? new Date().toISOString() : null,
        canvas_assignment_id: p.canvas_assignment_id ?? null, canvas_url: p.canvas_url ?? null,
        canvas_fingerprint: item.source === 'canvas' ? item.fingerprint : null,
      }).select('id').single();
      if (error) throw error;
      return { coursework_id: data.id };
    }
    case 'coursework_change': {
      const { data: old, error: readError } = await db.from('coursework')
        .select('title, due_at, duration_minutes, kind, canvas_url, canvas_fingerprint').eq('id', item.coursework_id!).eq('user_id', userId).single();
      if (readError) throw readError;
      const slot = await placeInClass(db, userId, item, p, editedDue, old);
      const { error } = await db.from('coursework')
        .update({
          title: p.title, due_at: slot?.due_at ?? p.due_at, kind: p.kind, canvas_url: p.canvas_url ?? undefined, canvas_fingerprint: item.fingerprint,
          ...(slot && { duration_minutes: slot.duration_minutes }),
        })
        .eq('id', item.coursework_id!).eq('user_id', userId);
      if (error) throw error;
      return old;
    }
    case 'office_hours': {
      const { data, error } = await db.from('class_patterns').insert({
        user_id: userId, class_id: item.class_id!, kind: 'office_hours', weekdays: p.weekdays, start_time: p.start_time, end_time: p.end_time, location: p.location ?? null,
      }).select('id').single();
      if (error) throw error;
      return { pattern_id: data.id };
    }
    case 'teacher_contact': {
      // Only fill what was found; never blank out something the user already entered.
      const changes = Object.fromEntries(['teacher', 'teacher_email', 'teacher_phone'].filter((k) => p[k]).map((k) => [k, p[k]]));
      if (!Object.keys(changes).length) return {};
      const { data: old, error: readError } = await db.from('classes').select('teacher, teacher_email, teacher_phone').eq('id', item.class_id!).eq('user_id', userId).single();
      if (readError) throw readError;
      const { error } = await db.from('classes').update(changes).eq('id', item.class_id!).eq('user_id', userId);
      if (error) throw error;
      return Object.fromEntries(Object.keys(changes).map((k) => [k, old[k as keyof typeof old]]));
    }
    default:
      throw new Error(`Unknown review kind ${item.kind}`);
  }
}

/** Reverse an approved item using the `undo` info saved when it was applied. */
async function unapplyItem(db: Db, userId: string, item: Tables<'review_items'>, undo: Record<string, never>): Promise<void> {
  const { error } =
    item.kind === 'coursework_new' ? await db.from('coursework').delete().eq('id', undo.coursework_id).eq('user_id', userId)
    : item.kind === 'coursework_change' ? await db.from('coursework').update(undo).eq('id', item.coursework_id!).eq('user_id', userId)
    : item.kind === 'office_hours' ? await db.from('class_patterns').delete().eq('id', undo.pattern_id).eq('user_id', userId)
    : item.kind === 'teacher_contact' && !Object.keys(undo).length ? { error: null }
    : item.kind === 'teacher_contact' ? await db.from('classes').update(undo).eq('id', item.class_id!).eq('user_id', userId)
    : { error: new Error(`Unknown review kind ${item.kind}`) };
  if (error) throw error;
}

/** Approve (optionally with edits) or reject pending review items owned by `userId`, or undo a decision (back to pending). */
export async function decideReviews(
  db: Db,
  userId: string,
  action: 'approve' | 'reject' | 'undo',
  ids: string[],
  edits: Record<string, Record<string, unknown>> = {},
): Promise<ReviewResult> {
  const result: ReviewResult = { approved: 0, rejected: 0, undone: 0, failed: [] };
  const statuses = action === 'undo' ? ['approved', 'rejected'] : ['pending'];
  const { data: found, error } = await db.from('review_items').select('*').eq('user_id', userId).in('id', ids);
  if (error) throw error;
  const skip = (id: string) => (result.skipped ??= []).push(id);
  const items = found.filter((i) => statuses.includes(i.status));
  found.filter((i) => !statuses.includes(i.status)).forEach((i) => skip(i.id));
  const decided_at = new Date().toISOString();

  if (action === 'undo') {
    for (const item of items) {
      try {
        const { undo, ...payload } = item.payload as Payload;
        if (item.status === 'approved' && !undo) throw new Error('This item was approved before undo existed');
        const { data: claimed, error: e } = await db.from('review_items').update({ status: 'pending', decided_at: null, payload })
          .eq('id', item.id).eq('user_id', userId).eq('status', item.status).select('id');
        if (e) throw e;
        if (!claimed.length) {
          skip(item.id);
          continue;
        }
        if (item.status === 'approved') {
          await unapplyItem(db, userId, item, undo as Record<string, never>).catch(async (err: unknown) => {
            const { error: revertError } = await db.from('review_items').update({ status: item.status, decided_at: item.decided_at, payload: item.payload })
              .eq('id', item.id).eq('user_id', userId);
            if (revertError) throw new Error(`${(err as Error).message} (and it could not be put back as approved: ${revertError.message})`, { cause: err });
            throw err;
          });
        }
        result.undone++;
      } catch (err) {
        result.failed.push({ id: item.id, error: (err as Error).message });
      }
    }
    return result;
  }

  if (action === 'reject') {
    const pending = items.map((i) => i.id);
    if (pending.length) {
      const { data: rejected, error: e } = await db.from('review_items').update({ status: 'rejected', decided_at })
        .eq('user_id', userId).in('id', pending).eq('status', 'pending').select('id');
      if (e) throw e;
      result.rejected = rejected.length;
      pending.filter((id) => !rejected.some((r) => r.id === id)).forEach(skip);
    }
    return result;
  }

  for (const item of items) {
    try {
      const edit = edits[item.id] ? reviewEditSchemas[item.kind as ReviewKind].parse(edits[item.id]) : {};
      const payload = { ...(item.payload as Payload), ...(edit as Payload) };
      const { data: claimed, error: claimError } = await db.from('review_items').update({ status: 'approved', decided_at })
        .eq('id', item.id).eq('user_id', userId).eq('status', 'pending').select('id');
      if (claimError) throw claimError;
      if (!claimed.length) {
        skip(item.id);
        continue;
      }
      let undo: Payload | undefined;
      try {
        undo = await applyItem(db, userId, item, payload, (edit as Payload).due_at);
        const { error: e } = await db.from('review_items').update({ payload: { ...payload, undo } }).eq('id', item.id).eq('user_id', userId);
        if (e) throw e;
      } catch (err) {
        if (undo) await unapplyItem(db, userId, item, undo as Record<string, never>);
        const { error: revertError } = await db.from('review_items').update({ status: 'pending', decided_at: null }).eq('id', item.id).eq('user_id', userId);
        if (revertError) throw new Error(`${(err as Error).message} (and it could not be put back in the Inbox: ${revertError.message})`, { cause: err });
        throw err;
      }
      result.approved++;
    } catch (err) {
      result.failed.push({ id: item.id, error: err instanceof z.ZodError ? err.issues[0].message : (err as Error).message });
    }
  }
  return result;
}
