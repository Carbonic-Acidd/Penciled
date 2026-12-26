import { describe, expect, it } from 'vitest';
import { itemFingerprint, itemKey, matchEarlier, type EarlierReview, type StoredWork, type SyllabusItem } from './earlier.js';

const NY = 'America/New_York';
const item = (title: string, date: string, time: string | null = null, kind = 'assignment'): SyllabusItem => ({ title, date, time, kind });
const review = (i: SyllabusItem, status: string, more: Partial<EarlierReview> = {}): EarlierReview => ({
  id: `review ${i.title} ${i.date}`, kind: 'coursework_new', external_key: itemKey('c1', i), fingerprint: itemFingerprint(itemKey('c1', i), i), status,
  created_at: '2027-01-10T12:00:00Z', coursework_id: null, payload: { title: i.title, kind: i.kind, due_at: `${i.date}T17:00:00Z` }, ...more,
});
const beforeTimes = (i: SyllabusItem, status: string, payload = {}) => {
  const now = review(i, status);
  return { ...now, fingerprint: now.external_key, payload: { ...(now.payload as object), ...payload } };
};
const stored = (i: SyllabusItem, due_at = `${i.date}T17:00:00Z`): StoredWork => ({ id: `work ${i.title}`, kind: i.kind, title: i.title, due_at, duration_minutes: null, source: 'syllabus' });
const read = (items: SyllabusItem[], reviews: EarlierReview[] = [], work: StoredWork[] = []) => {
  const earlier = matchEarlier('c1', items, reviews, work, NY);
  return items.map((i) => (earlier.reworded(i) ? 'reworded' : earlier.match(i).type));
};

describe('an item turned down or deleted earlier', () => {
  const [plain, late] = [item('Homework 3', '2027-02-05'), item('Homework 3', '2027-02-05', '23:59')];

  it.each([['rejected'], ['approved']])('stays gone when only one of the two readings gave a time (%s)', (status) => {
    expect(read([late], [review(plain, status)])).toEqual(['seen']);
    expect(read([plain], [review(late, status)])).toEqual(['seen']);
    expect(read([late], [beforeTimes(plain, status)])).toEqual(['seen']);
  });

  it('comes back when its date or its stated time really changed', () => {
    expect(read([item('Homework 3', '2027-02-12')], [review(plain, 'rejected')])).toEqual(['new']);
    expect(read([item('Homework 3', '2027-02-05', '17:00')], [review(late, 'rejected')])).toEqual(['new']);
  });
});

describe('an item imported before times were part of the match', () => {
  const midterm = item('Midterm 1', '2027-02-18', '12:00', 'exam');

  it('is left alone when nothing changed, and moves with a new time or date', () => {
    const past = [beforeTimes(midterm, 'approved', { time_stated: true })];
    expect(read([midterm], past, [stored(midterm)])).toEqual(['seen']);
    expect(read([{ ...midterm, time: '20:00' }], past, [stored(midterm)])).toEqual(['moved']);
    expect(read([{ ...midterm, date: '2027-02-25' }], past, [stored(midterm)])).toEqual(['moved']);
  });
});

describe('a pending item read again', () => {
  it('is replaced in place, unless the new reading only lost its time', () => {
    const old = item('Midterm 1', '2027-02-18', '18:00', 'exam');
    const next = { ...old, date: '2027-02-25' };
    expect(matchEarlier('c1', [next], [review(old, 'pending')], [], NY).match(next)).toEqual({ type: 'new', waiting: 'review Midterm 1 2027-02-18' });
    expect(read([{ ...old, time: null }], [review(old, 'pending')])).toEqual(['seen']);
  });
});

describe('a new title on the day of an item the new syllabus dropped', () => {
  const homework = item('Homework 3', '2027-02-05');

  it.each([
    ['Homework 3', 'HW #3', 'reworded'],
    ['Midterm 1', 'Midterm Exam One', 'reworded'],
    ['Homework 3', 'Homework 4', 'new'],
    ['Homework 3', 'Reading response', 'new'],
  ])('%s, then %s: %s', (before, after, expected) => {
    const old = item(before, '2027-02-05');
    expect(read([item(after, '2027-02-05')], [review(old, 'approved')], [stored(old)])).toEqual([expected]);
    expect(read([item(after, '2027-02-05')], [review(old, 'pending')])).toEqual([expected]);
  });

  it('flags nothing when two new items could be it', () => {
    expect(read([item('HW #3', '2027-02-05'), item('Lab report 3', '2027-02-05')], [], [stored(homework)])).toEqual(['new', 'new']);
  });

  it('flags nothing when the earlier item is still in the syllabus', () => {
    expect(read([homework, item('HW #3', '2027-02-05')], [], [stored(homework)])).toEqual(['seen', 'new']);
  });
});
