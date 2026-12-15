import { describe, expect, it } from 'vitest';
import type { CanvasAssignment } from './client.js';
import { classify, diffCanvas, fingerprint, isDone, type StoredCoursework, type StoredReview } from './diff.js';

const a = (id: number, extra: Partial<CanvasAssignment> = {}): CanvasAssignment => ({
  id, course_id: 1, name: `HW ${id}`, due_at: '2026-12-20T04:59:00Z', html_url: `https://c/${id}`,
  submission_types: ['online_upload'], submission: { workflow_state: 'unsubmitted', submitted_at: null }, ...extra,
});
const classes = new Map([[1, 'class-1']]);
const cw = (assignment: CanvasAssignment, extra: Partial<StoredCoursework> = {}): StoredCoursework => ({
  id: `cw-${assignment.id}`, canvas_assignment_id: assignment.id, canvas_fingerprint: fingerprint(assignment), is_completed: false,
  title: assignment.name, due_at: assignment.due_at!, kind: classify(assignment), ...extra,
});
const review = (assignment: CanvasAssignment, status: string, id = `r-${assignment.id}-${status}`): StoredReview => ({
  id, external_key: `canvas:${assignment.id}`, fingerprint: fingerprint(assignment), status, created_at: '2026-12-01T00:00:00Z',
});

describe('classify / isDone', () => {
  it('classifies by name and submission type', () => {
    expect(classify(a(1, { name: 'Midterm 2' }))).toBe('exam');
    expect(classify(a(1, { name: 'Final Exam', submission_types: ['online_quiz'] }))).toBe('exam');
    expect(classify(a(1, { name: 'Quiz 3', submission_types: ['online_quiz'] }))).toBe('quiz');
    expect(classify(a(1, { name: 'Reading quiz', is_quiz_assignment: true }))).toBe('quiz');
    expect(classify(a(1, { name: 'Finalize proposal' }))).toBe('assignment');
  });
  it('treats submitted or graded as done', () => {
    expect(isDone(a(1, { submission: { workflow_state: 'graded', submitted_at: null } }))).toBe(true);
    expect(isDone(a(1, { submission: { workflow_state: 'unsubmitted', submitted_at: '2026-12-01T00:00:00Z' } }))).toBe(true);
    expect(isDone(a(1))).toBe(false);
  });
});

describe('diffCanvas', () => {
  it('queues new items and skips items without a due date or an unmatched course', () => {
    const plan = diffCanvas([a(1), a(2, { due_at: null }), a(3, { course_id: 99 })], classes, [], []);
    expect(plan.reviews.map((r) => [r.kind, r.external_key, r.payload.class_id])).toEqual([['coursework_new', 'canvas:1', 'class-1']]);
  });

  it('does nothing for unchanged items', () => {
    const x = a(1);
    expect(diffCanvas([x], classes, [cw(x)], [review(x, 'approved')])).toEqual({ reviews: [], completeIds: [], supersededReviewIds: [] });
  });

  it('does not re-queue an item already pending', () => {
    const x = a(1);
    expect(diffCanvas([x], classes, [], [review(x, 'pending')]).reviews).toEqual([]);
  });

  it('keeps a rejected item hidden until Canvas changes it', () => {
    const x = a(1);
    expect(diffCanvas([x], classes, [], [review(x, 'rejected')]).reviews).toEqual([]);
    const moved = a(1, { due_at: '2026-12-22T04:59:00Z' });
    expect(diffCanvas([moved], classes, [], [review(x, 'rejected')]).reviews).toHaveLength(1);
  });

  it('does not bring back an approved item the user later deleted', () => {
    const x = a(1);
    expect(diffCanvas([x], classes, [], [review(x, 'approved')]).reviews).toEqual([]);
  });

  it('queues a change with the previous values and supersedes an older pending change', () => {
    const x = a(1);
    const v2 = a(1, { due_at: '2026-12-21T04:59:00Z' });
    const v3 = a(1, { due_at: '2026-12-22T04:59:00Z', name: 'HW 1 (revised)' });
    const plan = diffCanvas([v3], classes, [cw(x)], [review(v2, 'pending', 'old-pending')]);
    expect(plan.supersededReviewIds).toEqual(['old-pending']);
    expect(plan.reviews).toHaveLength(1);
    expect(plan.reviews[0]).toMatchObject({
      kind: 'coursework_change', coursework_id: 'cw-1',
      previous: { title: 'HW 1', due_at: '2026-12-20T04:59:00Z' },
      payload: { title: 'HW 1 (revised)', due_at: '2026-12-22T04:59:00Z' },
    });
  });

  it('completes stored items that were submitted in Canvas, without review', () => {
    const x = a(1);
    const done = a(1, { submission: { workflow_state: 'submitted', submitted_at: '2026-12-10T00:00:00Z' } });
    const plan = diffCanvas([done], classes, [cw(x)], []);
    expect(plan.completeIds).toEqual(['cw-1']);
    expect(plan.reviews).toEqual([]); // submission doesn't change the fingerprint
    expect(diffCanvas([done], classes, [cw(x, { is_completed: true })], []).completeIds).toEqual([]);
  });

  it('marks a brand-new submitted item as completed in its payload', () => {
    const done = a(5, { submission: { workflow_state: 'graded', submitted_at: null } });
    expect(diffCanvas([done], classes, [], []).reviews[0].payload.is_completed).toBe(true);
  });
});
