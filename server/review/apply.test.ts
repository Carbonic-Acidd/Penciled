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
    rpc(name: string, args: object) {
      const call: Call = { table: name, ops: [['rpc', args]] };
      calls.push(call);
      return Promise.resolve({ data: null, error: null, ...answer(call, calls) });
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
  it('saves the decision, the coursework and its undo in one call', async () => {
    const { db, calls } = fakeDb((call) => (call.table === 'approve_review_item' ? { data: true } : { data: [item('r1')] }));
    expect(await decideReviews(db, 'u1', 'approve', ['r1'])).toMatchObject({ approved: 1, failed: [] });
    const writes = calls.filter((c) => is(c, 'rpc') || is(c, 'insert') || is(c, 'update') || is(c, 'delete'));
    expect(writes.map((c) => c.table)).toEqual(['approve_review_item']);
    const args = writes[0].ops[0][1] as { item_id: string; new_payload: { undo: { coursework_id: string } }; change: { id: string; title: string } };
    expect(args).toMatchObject({ item_id: 'r1', change: { title: 'HW 1' } });
    expect(args.new_payload.undo.coursework_id).toBe(args.change.id);
  });

  it('reports a write that failed and writes nothing else', async () => {
    const { db, calls } = fakeDb((call) => (call.table === 'approve_review_item' ? { error: { message: 'write failed' } } : { data: [item('r1')] }));
    expect(await decideReviews(db, 'u1', 'approve', ['r1'])).toEqual({ approved: 0, rejected: 0, undone: 0, failed: [{ id: 'r1', error: 'write failed' }] });
    expect(calls.map((c) => c.table)).toEqual(['review_items', 'approve_review_item']);
  });
});

describe('decideReviews: items already decided elsewhere', () => {
  it('names the ones it left alone, decided before or during the call', async () => {
    const { db, calls } = fakeDb((call) => (is(call, 'rpc') ? { data: false } : is(call, 'update') ? { data: [] } : { data: [item('r1', 'rejected'), item('r2')] }));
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

  it('keeps what it rejected when a later group fails', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => `r${i}`);
    const listed = (call: Call) => call.ops.find(([op]) => op === 'in')![2] as string[];
    const { db } = fakeDb((call) => {
      if (!is(call, 'update')) return { data: listed(call).map((id) => item(id)) };
      return listed(call).includes('r100') ? { error: { message: 'update failed' } } : { data: listed(call).map((id) => ({ id })) };
    });
    const result = await decideReviews(db, 'u1', 'reject', ids);
    expect(result).toMatchObject({ rejected: 100, failed: ids.slice(100).map((id) => ({ id, error: 'update failed' })) });
    expect(result.skipped).toBeUndefined();
  });

  it('puts an item back to pending only from the status it was read in', async () => {
    const { db, calls } = fakeDb((call) => (is(call, 'rpc') ? { data: true } : { data: [item('r1', 'rejected')] }));
    expect(await decideReviews(db, 'u1', 'undo', ['r1'])).toMatchObject({ undone: 1, failed: [] });
    expect(calls[1]).toEqual({ table: 'undo_review_item', ops: [['rpc', { item_id: 'r1', was: 'rejected' }]] });
  });

  const approved = item('r1', 'approved', { title: 'HW 1', undo: { coursework_id: 'cw1' } });

  it('an undo that loses the race to another status change is named as left alone', async () => {
    const { db, calls } = fakeDb((call) => (is(call, 'rpc') ? { data: false } : { data: [approved] }));
    expect(await decideReviews(db, 'u1', 'undo', ['r1'])).toEqual({ approved: 0, rejected: 0, undone: 0, failed: [], skipped: ['r1'] });
    expect(calls.some((c) => c.table === 'coursework')).toBe(false);
  });

  it('reports an undo whose coursework cannot be taken off, and writes nothing else', async () => {
    const { db, calls } = fakeDb((call) => (is(call, 'rpc') ? { error: { message: 'delete failed' } } : { data: [approved] }));
    expect(await decideReviews(db, 'u1', 'undo', ['r1'])).toMatchObject({ undone: 0, failed: [{ id: 'r1', error: 'delete failed' }] });
    expect(calls.map((c) => c.table)).toEqual(['review_items', 'undo_review_item']);
  });
});
