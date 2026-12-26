import { getPushSender } from '../push/sender.js';
import { serverDb, userDb, type Db } from '../db.js';
import { getCanvasFeed } from './client.js';
import { diffCanvas } from './diff.js';
import { parseCanvasFeed } from './feed.js';

export type SyncResult =
  | { connected: false }
  | { connected: true; newItems: number; changedItems: number; unmatchedCourses: number };

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export async function syncCanvas(db: Db, userId: string, feed?: string | null): Promise<SyncResult> {
  feed ??= await getCanvasFeed(userId);
  if (!feed) return { connected: false };

  const { data: profile, error: profileError } = await db.from('profiles').select('timezone').eq('user_id', userId).single();
  if (profileError) throw profileError;
  const { courses, assignments } = parseCanvasFeed(feed, profile.timezone);
  if (courses.length) {
    const { error } = await db
      .from('canvas_courses')
      .upsert(courses.map((c) => ({ user_id: userId, canvas_course_id: c.id, name: c.code })), { onConflict: ['user_id', 'canvas_course_id'] });
    if (error) throw error;
  }

  const [{ data: mapping, error: mappingError }, { data: classes, error: classesError }] = await Promise.all([
    db.from('canvas_courses').select('id, canvas_course_id, class_id, is_skipped').eq('user_id', userId),
    db.from('classes').select('id, name').eq('user_id', userId),
  ]);
  if (mappingError || classesError) throw mappingError ?? classesError;

  // Match each new course once, by course code ("CS 3500" / "CS3500.12345" ↔ class "CS 3500 …"); the user can change it in Settings.
  for (const row of mapping ?? []) {
    if (row.class_id || row.is_skipped) continue;
    const code = courses.find((c) => c.id === row.canvas_course_id)?.code.match(/^[A-Za-z]{2,5}\s*\d{4}/)?.[0];
    const match = code && classes?.find((c) => squash(c.name).startsWith(squash(code)));
    if (match) {
      const { error } = await db.from('canvas_courses').update({ class_id: match.id }).eq('id', row.id).eq('user_id', userId);
      if (error) throw error;
      row.class_id = match.id;
    }
  }

  const classByCourse = new Map((mapping ?? []).filter((m) => m.class_id).map((m) => [m.canvas_course_id, m.class_id!]));

  const [{ data: coursework, error: courseworkError }, { data: reviews, error: reviewsError }] = await Promise.all([
    db.from('coursework').select('id, canvas_assignment_id, canvas_fingerprint, title, due_at, kind').eq('user_id', userId).isNotNull('canvas_assignment_id').order('id'),
    db.from('review_items').select('id, external_key, fingerprint, status, created_at').eq('user_id', userId).eq('source', 'canvas').order('id'),
  ]);
  if (courseworkError || reviewsError) throw courseworkError ?? reviewsError;
  const plan = diffCanvas(assignments, classByCourse, coursework, reviews);

  if (plan.supersededReviewIds.length) {
    const { error } = await db.from('review_items').delete().eq('user_id', userId).eq('status', 'pending').in('id', plan.supersededReviewIds);
    if (error) throw error;
  }
  let inserted: { id: string; kind: string }[] = [];
  if (plan.reviews.length) {
    const { data, error } = await db.from('review_items').insert(plan.reviews.map((r) => ({ ...r, user_id: userId, source: 'canvas' }))).select('id, kind');
    if (error) throw error;
    inserted = data;
  }
  const dropped = await dropDuplicatePending(db, userId);
  const queued = inserted.filter((r) => !dropped.includes(r.id));
  const { error: stampError } = await db.from('profiles').update({ last_canvas_sync_at: new Date().toISOString() }).eq('user_id', userId);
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

async function dropDuplicatePending(db: Db, userId: string): Promise<string[]> {
  const { data: pending, error: readError } = await db.from('review_items').select('id, external_key, fingerprint')
    .eq('user_id', userId).eq('source', 'canvas').eq('status', 'pending').order('created_at').order('id');
  if (readError) throw readError;
  const kept = new Set<string>();
  const duplicates: string[] = [];
  for (const r of pending) {
    const key = `${r.external_key} ${r.fingerprint}`;
    if (kept.has(key)) duplicates.push(r.id);
    else kept.add(key);
  }
  if (!duplicates.length) return [];
  const { error } = await db.from('review_items').delete().eq('user_id', userId).eq('status', 'pending').in('id', duplicates);
  if (error) throw error;
  return duplicates;
}

/** Sync every user who can sync (a saved feed link, or everyone when fixtures are on). Used by the daily cron. */
export async function syncAllUsers(): Promise<{ users: number; failed: number }> {
  const users = serverDb().from('user_secrets').select('user_id');
  const { data, error } = await (process.env.CANVAS_USE_FIXTURES === 'true' ? users : users.isNotNull('canvas_feed_url_encrypted'));
  if (error) throw error;
  let failed = 0;
  for (const { user_id } of data ?? []) {
    try {
      await syncCanvas(userDb(user_id), user_id);
    } catch (err) {
      failed++;
      console.error(`[cron] Canvas sync failed for ${user_id}`, err);
    }
  }
  return { users: data?.length ?? 0, failed };
}
