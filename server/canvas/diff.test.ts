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
  id, external_key: `canvas:${assignment.id}`, fingerprint: fingerprint(assignment), status, class_id: 'class-1', created_at: '2026-12-01T00:00:00Z',
  payload: { title: assignment.name, kind: classify(assignment), canvas_title: assignment.name },
});

describe('classify', () => {
  it('classifies by name', () => {
    expect(classify(a(1, { name: 'Midterm 2' }))).toBe('exam');
    expect(classify(a(1, { name: 'Final Exam Quiz' }))).toBe('exam');
    expect(classify(a(1, { name: 'Quiz 3' }))).toBe('quiz');
    expect(classify(a(1, { name: 'Reading Quizzes week 4' }))).toBe('quiz');
    expect(classify(a(1, { name: 'Finalize proposal' }))).toBe('assignment');
  });

  it('counts a final as an exam only when it is the final itself', () => {
    for (const name of ['Final Project', 'Final Paper', 'Final Essay']) expect(classify(a(1, { name }))).toBe('assignment');
    for (const name of ['Final Exam', 'Final Exams', 'Final Examination', 'Final', 'Midterm 2', 'Final Test', 'Final Tests', 'CS 3500 Final']) expect(classify(a(1, { name }))).toBe('exam');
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
    expect(diffCanvas([x], classes, [cw(x)], [review(x, 'approved')])).toEqual({ reviews: [], supersededReviewIds: [], moves: [] });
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

  it('queues a due date that changes and changes back', () => {
    const x = a(1);
    const moved = a(1, { due_at: '2026-12-21T04:59:00Z' });
    const history = [review(moved, 'approved', 'r-b'), { ...review(x, 'approved', 'r-a'), created_at: '2026-11-01T00:00:00Z' }];
    const plan = diffCanvas([x], classes, [cw(x, { canvas_fingerprint: fingerprint(moved), due_at: moved.due_at })], history);
    expect(plan.reviews).toHaveLength(1);
    expect(plan.reviews[0]).toMatchObject({ kind: 'coursework_change', payload: { due_at: x.due_at }, previous: { due_at: moved.due_at } });
  });

  it('drops a pending change once Canvas changes back to what the calendar has', () => {
    const x = a(1);
    const moved = a(1, { due_at: '2026-12-21T04:59:00Z' });
    expect(diffCanvas([x], classes, [cw(x)], [review(moved, 'pending', 'stale')])).toEqual({ reviews: [], supersededReviewIds: ['stale'], moves: [] });
  });

  it('does not bring back an item deleted after an approved change', () => {
    const x = a(1);
    const moved = a(1, { due_at: '2026-12-21T04:59:00Z' });
    expect(diffCanvas([moved], classes, [], [review(x, 'approved')]).reviews).toEqual([]);
  });

  it('does not queue a change again when its undone approval is back in the list', () => {
    const x = a(1);
    const b = a(1, { due_at: '2026-12-21T04:59:00Z' });
    const c = a(1, { due_at: '2026-12-22T04:59:00Z' });
    const history = [
      { ...review(c, 'rejected'), created_at: '2026-12-03T00:00:00Z' },
      { ...review(b, 'pending'), created_at: '2026-12-02T00:00:00Z' },
      review(x, 'approved'),
    ];
    expect(diffCanvas([b], classes, [cw(x)], history)).toEqual({ reviews: [], supersededReviewIds: [], moves: [] });
  });

  it('moves a waiting new item to the class its course is matched to now', () => {
    const x = a(1);
    const older = { ...review(a(1, { name: 'HW 1 v0' }), 'rejected'), created_at: '2026-11-01T00:00:00Z' };
    const wrong = { ...review(x, 'pending', 'wrong-class'), class_id: 'class-2' };
    expect(diffCanvas([x], classes, [], [wrong, older])).toEqual({ reviews: [], supersededReviewIds: [], moves: [{ id: 'wrong-class', class_id: 'class-1' }] });
  });

  it('leaves decided items, and changes to work already on the calendar, in their class', () => {
    const x = a(1);
    const later = a(1, { due_at: '2026-12-21T04:59:00Z' });
    const inClass2 = (r: StoredReview) => ({ ...r, class_id: 'class-2' });
    for (const status of ['approved', 'rejected']) expect(diffCanvas([x], classes, [], [inClass2(review(x, status))]).moves).toEqual([]);
    expect(diffCanvas([later], classes, [cw(x)], [inClass2(review(later, 'pending'))])).toEqual({ reviews: [], supersededReviewIds: [], moves: [] });
  });
});

describe('a Canvas change to an item the student renamed or retyped', () => {
  const original = a(1, { name: 'Unit 3 Assessment' });
  const mine = { title: 'Unit 3 test (bring calculator)', kind: 'exam' };
  const onCalendar = cw(original, mine);
  const later = { due_at: '2026-12-22T04:59:00Z' };
  const proposed = (now: CanvasAssignment, history: StoredReview[]) => diffCanvas([now], classes, [onCalendar], history).reviews[0].payload;
  const approved = review(original, 'approved');

  it('keeps the student’s title and type when only the due date moved', () => {
    expect(proposed({ ...original, ...later }, [approved])).toMatchObject({ ...mine, ...later });
  });

  it('keeps them when the student made the edit in the Inbox', () => {
    const editedInInbox = { ...approved, payload: { ...mine, canvas_title: original.name } };
    expect(proposed({ ...original, ...later }, [editedInInbox])).toMatchObject({ ...mine, ...later });
  });

  it('keeps them for items renamed on the calendar and approved before Canvas’s own title was stored', () => {
    const older = { ...approved, payload: { title: original.name, kind: 'exam' } };
    expect(proposed({ ...original, ...later }, [older])).toMatchObject({ ...mine, ...later });
  });

  it('proposes a new name from Canvas, and keeps the student’s type unless the name says otherwise', () => {
    expect(proposed({ ...original, name: 'Unit 3 and 4 Assessment' }, [approved])).toMatchObject({ title: 'Unit 3 and 4 Assessment', kind: 'exam' });
    expect(proposed({ ...original, name: 'Unit 3 Quiz' }, [approved])).toMatchObject({ title: 'Unit 3 Quiz', kind: 'quiz' });
  });

  it('still proposes a new name nobody has reviewed when the due date moves too', () => {
    const renamed = { ...original, name: 'Unit 3 and 4 Assessment' };
    const unseen = { ...review(renamed, 'pending'), created_at: '2026-12-02T00:00:00Z' };
    expect(proposed({ ...renamed, ...later }, [unseen, approved])).toMatchObject({ title: 'Unit 3 and 4 Assessment', ...later });
  });

  it('does not propose a rejected name again when the due date moves', () => {
    const renamed = { ...original, name: 'Unit 3 and 4 Assessment' };
    const turnedDown = { ...review(renamed, 'rejected'), created_at: '2026-12-02T00:00:00Z' };
    expect(proposed({ ...renamed, ...later }, [turnedDown, approved])).toMatchObject({ ...mine, ...later });
  });
});
