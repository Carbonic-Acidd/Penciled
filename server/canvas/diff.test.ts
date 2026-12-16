import { describe, expect, it } from 'vitest';
import { classify, diffCanvas, fingerprint, type StoredCoursework, type StoredReview } from './diff.js';
import type { CanvasAssignment } from './feed.js';

const a = (id: number, extra: Partial<CanvasAssignment> = {}): CanvasAssignment => ({
  id, course_id: 1, name: `HW ${id}`, due_at: '2026-12-20T04:59:00Z', html_url: `https://c/${id}`, ...extra,
});
const classes = new Map([[1, 'class-1']]);
const cw = (assignment: CanvasAssignment, extra: Partial<StoredCoursework> = {}): StoredCoursework => ({
  id: `cw-${assignment.id}`, canvas_assignment_id: assignment.id, canvas_fingerprint: fingerprint(assignment),
  title: assignment.name, due_at: assignment.due_at, kind: classify(assignment), ...extra,
});
const review = (assignment: CanvasAssignment, status: string, id = `r-${assignment.id}-${status}`): StoredReview => ({
  id, external_key: `canvas:${assignment.id}`, fingerprint: fingerprint(assignment), status, created_at: '2026-12-01T00:00:00Z',
});

describe('classify', () => {
  it('classifies by name', () => {
    expect(classify(a(1, { name: 'Midterm 2' }))).toBe('exam');
    expect(classify(a(1, { name: 'Final Exam Quiz' }))).toBe('exam');
    expect(classify(a(1, { name: 'Quiz 3' }))).toBe('quiz');
    expect(classify(a(1, { name: 'Reading Quizzes week 4' }))).toBe('quiz');
    expect(classify(a(1, { name: 'Finalize proposal' }))).toBe('assignment');
  });
});

describe('diffCanvas', () => {
  it('queues new items and skips items of an unmatched course', () => {
    const plan = diffCanvas([a(1), a(3, { course_id: 99 })], classes, [], []);
    expect(plan.reviews.map((r) => [r.kind, r.external_key, r.payload.class_id])).toEqual([['coursework_new', 'canvas:1', 'class-1']]);
  });

  it('proposes new items already past due as done, but never changes', () => {
    const now = new Date('2026-12-21T00:00:00Z');
    const plan = diffCanvas([a(1), a(2, { due_at: '2026-12-22T04:59:00Z' })], classes, [], [], now);
    expect(plan.reviews.map((r) => r.payload.is_completed)).toEqual([true, undefined]);
    const x = a(3);
    const change = diffCanvas([a(3, { name: 'HW 3 v2' })], classes, [cw(x)], [], now);
    expect(change.reviews[0].payload.is_completed).toBeUndefined();
  });

  it('does nothing for unchanged items', () => {
    const x = a(1);
    expect(diffCanvas([x], classes, [cw(x)], [review(x, 'approved')])).toEqual({ reviews: [], supersededReviewIds: [] });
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
});
