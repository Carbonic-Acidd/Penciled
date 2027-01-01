import { createHash } from 'node:crypto';
import type { Json } from '../../shared/database.types.js';
import type { CanvasAssignment } from './feed.js';

export type CanvasKind = 'assignment' | 'quiz' | 'exam';

export function classify(a: Pick<CanvasAssignment, 'name'>): CanvasKind {
  if (/\b(exams?|examinations?|midterms?|final\s+tests?)\b|\bfinal\b(?!\s+[a-z])/i.test(a.name)) return 'exam';
  if (/\bquiz/i.test(a.name)) return 'quiz';
  return 'assignment';
}

export function fingerprint(a: CanvasAssignment): string {
  const fields = { title: a.name, due_at: a.due_at, kind: classify(a), url: a.html_url };
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex').slice(0, 32);
}

export type CanvasPayload = {
  title: string;
  canvas_title: string;
  kind: string;
  due_at: string;
  class_id: string;
  canvas_assignment_id: number;
  canvas_url: string;
  is_completed?: boolean;
};

export type StoredCoursework = { id: string; canvas_assignment_id: number | null; canvas_fingerprint: string | null; title: string; due_at: string; kind: string };
export type StoredReview = { id: string; external_key: string | null; fingerprint: string | null; status: string; class_id: string | null; created_at: string; payload: Json };

export type NewReview = {
  kind: 'coursework_new' | 'coursework_change';
  class_id: string;
  coursework_id: string | null;
  external_key: string;
  fingerprint: string;
  payload: CanvasPayload;
  previous: { title: string; due_at: string; kind: string } | null;
};

export type ClassMove = { id: string; class_id: string };
export type SyncPlan = { reviews: NewReview[]; supersededReviewIds: string[]; moves: ClassMove[] };

function lastReviewedTitle(history: StoredReview[]): string | null {
  const payload = history.find((r) => r.status !== 'pending')?.payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const title = payload.canvas_title ?? payload.title;
  return typeof title === 'string' ? title : null;
}

function nameAndType(a: CanvasAssignment, cw: StoredCoursework | undefined, history: StoredReview[]): { title: string; kind: string } {
  const before = lastReviewedTitle(history);
  const now = { title: a.name, kind: classify(a) };
  if (!cw || before === null) return now;
  return {
    title: before === a.name ? cw.title : now.title,
    kind: classify({ name: before }) === now.kind ? cw.kind : now.kind,
  };
}

/**
 * Compare Canvas's current list with what's stored. Only new or changed items become review items:
 * an item on the calendar is queued when Canvas differs from both it and the last version reviewed;
 * one not on the calendar is never brought back once approved (the user deleted it), and a rejected
 * version stays hidden until Canvas changes it. A pending older version is dropped. Completion is the
 * user's to mark: the feed carries no submission status, so a new item already past due is proposed as done (the user can untick it in review).
 * `classByCourse` holds only matched courses; assignments of unmatched courses wait.
 */
export function diffCanvas(
  assignments: CanvasAssignment[],
  classByCourse: Map<number, string>,
  coursework: StoredCoursework[],
  reviews: StoredReview[],
  now = new Date(),
): SyncPlan {
  const plan: SyncPlan = { reviews: [], supersededReviewIds: [], moves: [] };
  const cwByCanvasId = new Map(coursework.filter((c) => c.canvas_assignment_id != null).map((c) => [c.canvas_assignment_id!, c]));
  const reviewsByKey = new Map<string, StoredReview[]>();
  for (const r of [...reviews].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    if (!r.external_key) continue;
    if (!reviewsByKey.has(r.external_key)) reviewsByKey.set(r.external_key, []);
    reviewsByKey.get(r.external_key)!.push(r);
  }

  for (const a of assignments) {
    const classId = classByCourse.get(a.course_id);
    if (!classId) continue;
    const key = `canvas:${a.id}`;
    const fp = fingerprint(a);
    const cw = cwByCanvasId.get(a.id);
    const history = reviewsByKey.get(key) ?? [];

    plan.supersededReviewIds.push(...history.filter((r) => r.status === 'pending' && r.fingerprint !== fp).map((r) => r.id));
    if (!cw) plan.moves.push(...history.filter((r) => r.status === 'pending' && r.fingerprint === fp && r.class_id !== classId).map((r) => ({ id: r.id, class_id: classId })));
    const seen = cw
      ? cw.canvas_fingerprint === fp || history[0]?.fingerprint === fp || history.some((r) => r.status === 'pending' && r.fingerprint === fp)
      : history.some((r) => r.status === 'approved' || r.fingerprint === fp);
    if (seen) continue;

    plan.reviews.push({
      kind: cw ? 'coursework_change' : 'coursework_new',
      class_id: classId,
      coursework_id: cw?.id ?? null,
      external_key: key,
      fingerprint: fp,
      payload: {
        ...nameAndType(a, cw, history), canvas_title: a.name, due_at: a.due_at, class_id: classId, canvas_assignment_id: a.id, canvas_url: a.html_url,
        ...(!cw && new Date(a.due_at) < now && { is_completed: true }),
      },
      previous: cw ? { title: cw.title, due_at: cw.due_at, kind: cw.kind } : null,
    });
  }
  return plan;
}
