import { chunks } from '../../shared/chunks.js';
import type { Json } from '../../shared/database.types.js';
import { inParallel } from '../../shared/quick-add-undo.js';
import { getPushSender } from '../push/sender.js';
import { selectAll, type Db } from '../supabase.js';
import { getCanvasFeed } from './client.js';
import { diffCanvas, type ClassMove } from './diff.js';
import { parseCanvasFeed } from './feed.js';

export type SyncResult =
  | { connected: false }
  | { connected: true; newItems: number; changedItems: number; unmatchedCourses: number };

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Pull the user's Canvas Calendar Feed. New/changed assignments go to the review list (never straight
 * to the calendar). `feed` (ICS text) is for tests; by default it's fetched. Uses the service client,
 * so every query filters by user_id.
 */
export async function syncCanvas(service: Db, userId: string, feed?: string | null): Promise<SyncResult> {
  feed ??= await getCanvasFeed(service, userId);
  if (!feed) return { connected: false };

  const { data: profile, error: profileError } = await service.from('profiles').select('timezone').eq('user_id', userId).single();
  if (profileError) throw profileError;
  const { courses, assignments } = parseCanvasFeed(feed, profile.timezone);
  if (courses.length) {
    const { error } = await service
      .from('canvas_courses')
      .upsert(courses.map((c) => ({ user_id: userId, canvas_course_id: c.id, name: c.code })), { onConflict: 'user_id,canvas_course_id' });
    if (error) throw error;
  }

  const [{ data: mapping, error: mappingError }, { data: classes, error: classesError }] = await Promise.all([
    service.from('canvas_courses').select('id, canvas_course_id, class_id, is_skipped').eq('user_id', userId),
    service.from('classes').select('id, name').eq('user_id', userId),
  ]);
  if (mappingError || classesError) throw mappingError ?? classesError;

  // Match each new course once, by course code ("CS 3500" / "CS3500.12345" ↔ class "CS 3500 …"); the user can change it in Settings.
  for (const row of mapping ?? []) {
    if (row.class_id || row.is_skipped) continue;
    const code = courses.find((c) => c.id === row.canvas_course_id)?.code.match(/^[A-Za-z]{2,5}\s*\d{4}/)?.[0];
    const match = code && classes?.find((c) => squash(c.name).startsWith(squash(code)));
    if (match) {
      const { error } = await service.from('canvas_courses').update({ class_id: match.id }).eq('id', row.id).eq('user_id', userId);
      if (error) throw error;
      row.class_id = match.id;
    }
  }

  const classByCourse = new Map((mapping ?? []).filter((m) => m.class_id).map((m) => [m.canvas_course_id, m.class_id!]));

  const [coursework, reviews] = await Promise.all([
    selectAll((from, to) => service.from('coursework').select('id, canvas_assignment_id, canvas_fingerprint, title, due_at, kind').eq('user_id', userId).not('canvas_assignment_id', 'is', null).order('id').range(from, to)),
    selectAll((from, to) => service.from('review_items').select('id, external_key, fingerprint, status, class_id, created_at').eq('user_id', userId).eq('source', 'canvas').order('id').range(from, to)),
  ]);
  const plan = diffCanvas(assignments, classByCourse, coursework, reviews);

  await deleteWaiting(service, userId, plan.supersededReviewIds);
  await moveWaiting(service, userId, plan.moves);
  let inserted: { id: string; kind: string }[] = [];
  if (plan.reviews.length) {
    const { data, error } = await service.from('review_items').insert(plan.reviews.map((r) => ({ ...r, user_id: userId, source: 'canvas' }))).select('id, kind');
    if (error) throw error;
    inserted = data;
  }
  const dropped = await dropDuplicatePending(service, userId);
  const queued = inserted.filter((r) => !dropped.includes(r.id));
  const { error: stampError } = await service.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', userId);
  if (stampError) throw stampError;

  if (queued.length) {
    const n = queued.length;
    await getPushSender().send(userId, { title: `${n} Canvas item${n === 1 ? '' : 's'} to review`, body: 'Tap to open the review list.', url: '/review' });
  }
  return {
    connected: true,
    newItems: queued.filter((r) => r.kind === 'coursework_new').length,
    changedItems: queued.filter((r) => r.kind === 'coursework_change').length,
    unmatchedCourses: (mapping ?? []).filter((m) => !m.class_id && !m.is_skipped).length,
  };
}

async function moveWaiting(service: Db, userId: string, moves: ClassMove[]): Promise<void> {
  if (!moves.length) return;
  const waiting = () => service.from('review_items');
  const read = await Promise.all(chunks(moves.map((m) => m.id)).map((some) => waiting().select('id, payload').eq('user_id', userId).eq('status', 'pending').in('id', some).throwOnError()));
  const classFor = new Map(moves.map((m) => [m.id, m.class_id]));
  const failed = await inParallel(read.flatMap((r) => r.data).map(({ id, payload }) => () => {
    const class_id = classFor.get(id)!;
    return waiting().update({ class_id, payload: { ...(payload as Record<string, Json>), class_id } }).eq('user_id', userId).eq('status', 'pending').eq('id', id);
  }));
  if (failed) throw failed;
}

async function dropDuplicatePending(service: Db, userId: string): Promise<string[]> {
  const pending = await selectAll((from, to) => service.from('review_items').select('id, external_key, fingerprint')
    .eq('user_id', userId).eq('source', 'canvas').eq('status', 'pending').order('created_at').order('id').range(from, to));
  const kept = new Set<string>();
  const duplicates: string[] = [];
  for (const r of pending) {
    const key = `${r.external_key} ${r.fingerprint}`;
    if (kept.has(key)) duplicates.push(r.id);
    else kept.add(key);
  }
  await deleteWaiting(service, userId, duplicates);
  return duplicates;
}

async function deleteWaiting(service: Db, userId: string, ids: string[]): Promise<void> {
  for (const some of chunks(ids)) {
    const { error } = await service.from('review_items').delete().eq('user_id', userId).eq('status', 'pending').in('id', some);
    if (error) throw error;
  }
}

/** Sync every user who can sync (a saved feed link, or everyone when fixtures are on). Used by the daily cron. */
export async function syncAllUsers(service: Db): Promise<{ users: number; failed: number }> {
  const query = process.env.CANVAS_USE_FIXTURES === 'true'
    ? service.from('user_secrets').select('user_id')
    : service.from('user_secrets').select('user_id').not('canvas_feed_url_encrypted', 'is', null);
  const { data, error } = await query;
  if (error) throw error;
  let failed = 0;
  for (const { user_id } of data ?? []) {
    try {
      await syncCanvas(service, user_id);
    } catch (err) {
      failed++;
      console.error(`[cron] Canvas sync failed for ${user_id}`, err);
    }
  }
  return { users: data?.length ?? 0, failed };
}
