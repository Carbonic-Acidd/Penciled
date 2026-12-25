import { describe, expect, it } from 'vitest';
import type { Db } from '../supabase.js';
import { decideReviews } from './apply.js';

type Call = { table: string; ops: unknown[][] };
type Answer = { data?: unknown; error?: { message: string } | null };

function fakeDb(answer: (call: Call, calls: Call[]) => Answer) {
  const calls: Call[] = [];
  const db = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const chain: object = new Proxy({}, {
        get(_, key: string) {
          if (key === 'then') return (done: (r: object) => void) => done({ data: null, error: null, ...answer(call, calls) });
          return (...args: unknown[]) => {
            call.ops.push([key, ...args]);
            return chain;
          };
        },
      });
      return chain;
    },
  };
  return { db: db as unknown as Db, calls };
}

const is = (call: Call, op: string) => call.ops.some(([k]) => k === op);
const reviewUpdates = (calls: Call[]) => calls.filter((c) => c.table === 'review_items' && is(c, 'update'));
const item = (id: string, status = 'pending', payload: object = { title: 'HW 1', kind: 'assignment', due_at: '2027-03-01T04:59:00Z' }) => ({
  id, user_id: 'u1', kind: 'coursework_new', source: 'syllabus', class_id: 'c1', coursework_id: null, fingerprint: null, status, decided_at: null, payload,
});

describe('decideReviews: approve', () => {
  it('takes the coursework back off and returns the item to pending when saving its undo fails', async () => {
    const { db, calls } = fakeDb((call, all) => {
      if (call.table === 'coursework') return is(call, 'insert') ? { data: { id: 'cw1' } } : {};
      if (!is(call, 'update')) return { data: [item('r1')] };
      const n = reviewUpdates(all).indexOf(call);
      return n === 0 ? { data: [{ id: 'r1' }] } : n === 1 ? { error: { message: 'write failed' } } : {};
    });
    const result = await decideReviews(db, 'u1', 'approve', ['r1']);
    expect(result).toEqual({ approved: 0, rejected: 0, undone: 0, failed: [{ id: 'r1', error: 'write failed' }] });
    expect(calls.some((c) => c.table === 'coursework' && is(c, 'delete') && c.ops.some(([k, col, v]) => k === 'eq' && col === 'id' && v === 'cw1'))).toBe(true);
    expect(reviewUpdates(calls)[2].ops[0]).toEqual(['update', { status: 'pending', decided_at: null }]);
  });

  it('reports a failed return to pending along with the failure that caused it', async () => {
    const { db } = fakeDb((call, all) => {
      if (call.table === 'coursework') return { error: { message: 'insert failed' } };
      if (!is(call, 'update')) return { data: [item('r1')] };
      return reviewUpdates(all).indexOf(call) === 0 ? { data: [{ id: 'r1' }] } : { error: { message: 'revert failed' } };
    });
    const { failed } = await decideReviews(db, 'u1', 'approve', ['r1']);
    expect(failed).toHaveLength(1);
    expect(failed[0].error).toContain('insert failed');
    expect(failed[0].error).toContain('revert failed');
  });
});

describe('decideReviews: items already decided elsewhere', () => {
  it('names the ones it left alone, decided before or during the call', async () => {
    const { db, calls } = fakeDb((call) => (is(call, 'update') ? { data: [] } : { data: [item('r1', 'rejected'), item('r2')] }));
    expect(await decideReviews(db, 'u1', 'approve', ['r1', 'r2'])).toEqual({ approved: 0, rejected: 0, undone: 0, failed: [], skipped: ['r1', 'r2'] });
    expect(calls.some((c) => c.table === 'coursework')).toBe(false);
    expect(await decideReviews(db, 'u1', 'reject', ['r1', 'r2'])).toEqual({ approved: 0, rejected: 0, undone: 0, failed: [], skipped: ['r1', 'r2'] });
  });
});

describe('decideReviews: reject and undo', () => {
  it('rejects only items still pending, and counts only those', async () => {
    const { db, calls } = fakeDb((call) => (is(call, 'update') ? { data: [{ id: 'r2' }] } : { data: [item('r1'), item('r2')] }));
    expect(await decideReviews(db, 'u1', 'reject', ['r1', 'r2'])).toMatchObject({ rejected: 1, failed: [] });
    expect(reviewUpdates(calls)[0].ops).toContainEqual(['eq', 'status', 'pending']);
  });

  it('puts an item back to pending only from the status it was read in', async () => {
    const { db, calls } = fakeDb((call) => (is(call, 'update') ? { data: [{ id: 'r1' }] } : { data: [item('r1', 'rejected')] }));
    expect(await decideReviews(db, 'u1', 'undo', ['r1'])).toMatchObject({ undone: 1, failed: [] });
    expect(reviewUpdates(calls)[0].ops).toContainEqual(['eq', 'status', 'rejected']);
  });

  const approved = item('r1', 'approved', { title: 'HW 1', undo: { coursework_id: 'cw1' } });

  it('an undo that loses the race to another status change leaves the coursework in place', async () => {
    const { db, calls } = fakeDb((call) => (call.table !== 'review_items' ? {} : is(call, 'update') ? { data: [] } : { data: [approved] }));
    expect(await decideReviews(db, 'u1', 'undo', ['r1'])).toMatchObject({ undone: 0, failed: [] });
    expect(calls.some((c) => c.table === 'coursework')).toBe(false);
  });

  it('an undo whose coursework cannot be taken off puts the item back as approved', async () => {
    const { db, calls } = fakeDb((call) => (call.table === 'coursework' ? { error: { message: 'delete failed' } } : is(call, 'update') ? { data: [{ id: 'r1' }] } : { data: [approved] }));
    expect(await decideReviews(db, 'u1', 'undo', ['r1'])).toMatchObject({ undone: 0, failed: [{ id: 'r1', error: 'delete failed' }] });
    expect(reviewUpdates(calls)[1].ops[0]).toEqual(['update', { status: 'approved', decided_at: null, payload: approved.payload }]);
  });
});
