import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { isTest } from '../../shared/coursework.js';
import type { Json, Tables } from '../../shared/database.types.js';
import { importKeepsTime, snapToMeeting, timeChanged } from '../../shared/replace-class.js';
import { doneOnApprove, reviewEditSchemas, type ReviewKind, type ReviewResult } from '../../shared/review.js';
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
    return { due_at: p.due_at, duration_minutes: p.duration_minutes ?? null };
  }
  return null;
}

async function changeFor(db: Db, userId: string, item: Tables<'review_items'>, payload: Payload, editedDue?: unknown): Promise<{ change: Payload; undo: Payload }> {
  const p = payload as Record<string, never>;
  switch (item.kind) {
    case 'coursework_new': {
      const id = randomUUID();
      const slot = await placeInClass(db, userId, item, p, editedDue);
      return {
        change: {
          id, class_id: p.class_id ?? item.class_id, kind: p.kind, title: p.title, due_at: slot?.due_at ?? p.due_at,
          duration_minutes: slot ? slot.duration_minutes : (p.duration_minutes ?? null), details: p.details ?? null,
          is_completed: doneOnApprove(p), completed_at: doneOnApprove(p) ? new Date().toISOString() : null,
          canvas_assignment_id: p.canvas_assignment_id ?? null, canvas_url: p.canvas_url ?? null,
          canvas_fingerprint: item.source === 'canvas' ? item.fingerprint : null,
        },
        undo: { coursework_id: id },
      };
    }
    case 'coursework_change': {
      const { data: old, error } = await db.from('coursework')
        .select('title, due_at, duration_minutes, kind, canvas_url, canvas_fingerprint').eq('id', item.coursework_id!).eq('user_id', userId).single();
      if (error) throw error;
      const atSync = item.previous as Payload | null;
      const title = p.title === atSync?.title ? old.title : p.title;
      const kind = p.kind === atSync?.kind ? old.kind : p.kind;
      const resolved: Payload = { ...payload, kind };
      const slot = await placeInClass(db, userId, item, resolved as Record<string, never>, editedDue, old);
      const duration = slot ? slot.duration_minutes : (p.duration_minutes ?? undefined);
      return {
        change: {
          title, due_at: slot?.due_at ?? p.due_at, kind,
          ...(duration !== undefined && { duration_minutes: duration }),
          ...(payload.canvas_url ? { canvas_url: payload.canvas_url } : {}),
          ...(item.source === 'canvas' && { canvas_fingerprint: item.fingerprint }),
        },
        undo: old,
      };
    }
    case 'office_hours': {
      const id = randomUUID();
      return { change: { id, weekdays: p.weekdays, start_time: p.start_time, end_time: p.end_time, location: p.location ?? null }, undo: { pattern_id: id } };
    }
    case 'teacher_contact': {
      // Only fill what was found; never blank out something the user already entered.
      const change = Object.fromEntries(['teacher', 'teacher_email', 'teacher_phone'].filter((k) => p[k]).map((k) => [k, p[k]]));
      const { data: old, error } = await db.from('classes').select('teacher, teacher_email, teacher_phone').eq('id', item.class_id!).eq('user_id', userId).single();
      if (error) throw error;
      return { change, undo: Object.fromEntries(Object.keys(change).map((k) => [k, old[k as keyof typeof old]])) };
    }
    default:
      throw new Error(`Unknown review kind ${item.kind}`);
  }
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
        const { data: undone, error: e } = await db.rpc('undo_review_item', { item_id: item.id, was: item.status });
        if (e) throw e;
        if (undone) result.undone++;
        else skip(item.id);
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
      const { change, undo } = await changeFor(db, userId, item, payload, (edit as Payload).due_at);
      const { data: approved, error: e } = await db.rpc('approve_review_item', { item_id: item.id, new_payload: { ...payload, undo }, change });
      if (e) throw e;
      if (approved) result.approved++;
      else skip(item.id);
    } catch (err) {
      result.failed.push({ id: item.id, error: err instanceof z.ZodError ? err.issues[0].message : (err as Error).message });
    }
  }
  return result;
}
