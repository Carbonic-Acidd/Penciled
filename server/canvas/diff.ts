import { createHash } from 'node:crypto';
import type { CanvasAssignment } from './client.js';

export type CourseworkKind = 'assignment' | 'quiz' | 'exam';

/** exam/midterm/final in the name → exam (even if given as a Canvas quiz); online quiz → quiz; else assignment. */
export function classify(a: Pick<CanvasAssignment, 'name' | 'submission_types' | 'is_quiz_assignment'>): CourseworkKind {
  if (/\b(exam|midterm|final)\b/i.test(a.name)) return 'exam';
  if (a.is_quiz_assignment || a.submission_types.includes('online_quiz')) return 'quiz';
  return 'assignment';
}

export function isDone(a: Pick<CanvasAssignment, 'submission'>): boolean {
  const s = a.submission;
  return !!s && (!!s.submitted_at || ['submitted', 'graded', 'pending_review', 'complete'].includes(s.workflow_state));
}

export function fingerprint(a: CanvasAssignment): string {
  const fields = { title: a.name, due_at: a.due_at, kind: classify(a), url: a.html_url };
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex').slice(0, 32);
}

export type CanvasPayload = {
  title: string;
  kind: CourseworkKind;
  due_at: string;
  class_id: string;
  canvas_assignment_id: number;
  canvas_url: string;
  is_completed: boolean;
};

export type StoredCoursework = { id: string; canvas_assignment_id: number | null; canvas_fingerprint: string | null; is_completed: boolean; title: string; due_at: string; kind: string };
export type StoredReview = { id: string; external_key: string | null; fingerprint: string | null; status: string; created_at: string };

export type NewReview = {
  kind: 'coursework_new' | 'coursework_change';
  class_id: string;
  coursework_id: string | null;
  external_key: string;
  fingerprint: string;
  payload: CanvasPayload;
  previous: { title: string; due_at: string; kind: string } | null;
};

export type SyncPlan = { reviews: NewReview[]; completeIds: string[]; supersededReviewIds: string[] };

/**
 * Compare Canvas's current list with what's stored. Only new or changed items become review items;
 * a fingerprint already pending, rejected or approved is never re-queued (rejected stays hidden until
 * Canvas changes it). Submitted items that are already on the calendar are completed directly.
 * `classByCourse` holds only matched courses; assignments of unmatched courses wait.
 */
export function diffCanvas(
  assignments: CanvasAssignment[],
  classByCourse: Map<number, string>,
  coursework: StoredCoursework[],
  reviews: StoredReview[],
): SyncPlan {
  const plan: SyncPlan = { reviews: [], completeIds: [], supersededReviewIds: [] };
  const cwByCanvasId = new Map(coursework.filter((c) => c.canvas_assignment_id != null).map((c) => [c.canvas_assignment_id!, c]));
  const reviewsByKey = new Map<string, StoredReview[]>();
  for (const r of [...reviews].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    if (!r.external_key) continue;
    if (!reviewsByKey.has(r.external_key)) reviewsByKey.set(r.external_key, []);
    reviewsByKey.get(r.external_key)!.push(r);
  }

  for (const a of assignments) {
    const classId = classByCourse.get(a.course_id);
    if (!a.due_at || !classId) continue;
    const key = `canvas:${a.id}`;
    const fp = fingerprint(a);
    const cw = cwByCanvasId.get(a.id);
    const history = reviewsByKey.get(key) ?? [];

    if (cw && isDone(a) && !cw.is_completed) plan.completeIds.push(cw.id);
    if (cw?.canvas_fingerprint === fp) continue;
    if (history.some((r) => r.fingerprint === fp)) continue;

    // A newer version replaces any older version still waiting in the review list.
    plan.supersededReviewIds.push(...history.filter((r) => r.status === 'pending').map((r) => r.id));
    plan.reviews.push({
      kind: cw ? 'coursework_change' : 'coursework_new',
      class_id: classId,
      coursework_id: cw?.id ?? null,
      external_key: key,
      fingerprint: fp,
      payload: { title: a.name, kind: classify(a), due_at: a.due_at, class_id: classId, canvas_assignment_id: a.id, canvas_url: a.html_url, is_completed: isDone(a) },
      previous: cw ? { title: cw.title, due_at: cw.due_at, kind: cw.kind } : null,
    });
  }
  return plan;
}
