import { beforeEach, describe, expect, it, vi } from 'vitest';
import { encrypt } from '../crypto.js';
import { HttpError } from '../http.js';
import type { Db } from '../db.js';
import { getCanvasFeed } from './client.js';
import { fixtureFeed } from './client-fixture.js';
import { parseCanvasFeed } from './feed.js';
import { syncCanvas } from './sync.js';

const send = vi.fn();
vi.mock('../push/sender.js', () => ({ getPushSender: () => ({ send }) }));

process.env.TOKEN_ENCRYPTION_KEY ??= Buffer.alloc(32, 7).toString('base64');

type Result = { data: unknown; error: unknown };
type Call = { table: string; op: string; filters: unknown[][] };
const WRITES = ['insert', 'update', 'delete', 'upsert'];

function fakeDb(answer: (q: Call) => Result | undefined) {
  const calls: Call[] = [];
  const db = {
    from: (table: string) => {
      const q: Call = { table, op: 'select', filters: [] };
      calls.push(q);
      const result = () => answer(q) ?? { data: q.op === 'select' ? [] : null, error: null };
      const query: Record<string, unknown> = new Proxy({}, {
        get: (_, key) => {
          if (key === 'then') return (resolve: (r: Result) => unknown) => resolve(result());
          return (...args: unknown[]) => {
            if (WRITES.includes(String(key))) q.op = String(key);
            else if (key !== 'select') q.filters.push([key, ...args]);
            if (key === 'single' || key === 'maybeSingle') return Promise.resolve(result());
            return query;
          };
        },
      });
      return query;
    },
  } as unknown as Db;
  const writes = () => calls.filter((c) => c.op !== 'select').map((c) => `${c.table}.${c.op}`);
  return { db, calls, writes };
}

const has = (q: Call, ...filter: unknown[]) => q.filters.some((f) => JSON.stringify(f) === JSON.stringify(filter));
const isPendingRead = (q: Call) => q.table === 'review_items' && q.op === 'select' && has(q, 'eq', 'status', 'pending');

const base: Record<string, Result> = {
  'profiles.select': { data: { timezone: 'America/New_York' }, error: null },
  'canvas_courses.select': { data: [{ id: 'cc1', canvas_course_id: 9101, class_id: 'class-1' }], error: null },
};
const byTable = (results: Record<string, Result>) => (q: Call) => results[`${q.table}.${q.op}`];

describe('syncCanvas', () => {
  beforeEach(() => send.mockReset());

  it('stops before writing when the review history cannot be read', async () => {
    const error = new Error('read failed');
    const { db, writes } = fakeDb(byTable({ ...base, 'review_items.select': { data: null, error } }));
    await expect(syncCanvas(db, 'u1', fixtureFeed())).rejects.toBe(error);
    expect(writes()).toEqual(['canvas_courses.upsert']);
  });

  it('leaves a course the user chose not to import alone, and still matches the undecided ones', async () => {
    const mapping = [{ id: 'cc1', canvas_course_id: 9101, class_id: null, is_skipped: true }, { id: 'cc2', canvas_course_id: 9102, class_id: null, is_skipped: false }];
    const names = Object.fromEntries(parseCanvasFeed(fixtureFeed(), 'America/New_York').courses.map((c) => [c.id, c.code]));
    const { db, calls } = fakeDb(byTable({
      ...base,
      'canvas_courses.select': { data: mapping, error: null },
      'review_items.insert': { data: [], error: null },
      'classes.select': { data: [{ id: 'class-1', name: names[9101] }, { id: 'class-2', name: names[9102] }], error: null },
    }));
    expect(await syncCanvas(db, 'u1', fixtureFeed())).toMatchObject({ unmatchedCourses: 0 });
    const matched = calls.filter((c) => c.table === 'canvas_courses' && c.op === 'update');
    expect(matched).toHaveLength(1);
    expect(has(matched[0], 'eq', 'id', 'cc2')).toBe(true);
  });

  it('does not stamp the sync when removing superseded items fails', async () => {
    const error = new Error('delete failed');
    const { db, writes } = fakeDb(byTable({
      ...base,
      'review_items.select': { data: [{ id: 'old', external_key: 'canvas:70002', fingerprint: 'x', status: 'pending', created_at: '2026-12-01T00:00:00Z' }], error: null },
      'review_items.delete': { data: null, error },
    }));
    await expect(syncCanvas(db, 'u1', fixtureFeed())).rejects.toBe(error);
    expect(writes()).not.toContain('profiles.update');
  });

  it('removes duplicates an earlier sync left, even when nothing is new', async () => {
    const dupes = [{ id: 'a1', external_key: 'canvas:1', fingerprint: 'f' }, { id: 'a2', external_key: 'canvas:1', fingerprint: 'f' }];
    const { db, calls } = fakeDb((q) => (isPendingRead(q) ? { data: dupes, error: null } : byTable({ 'profiles.select': base['profiles.select'] })(q)));
    await syncCanvas(db, 'u1', fixtureFeed());
    const deletes = calls.filter((c) => c.table === 'review_items' && c.op === 'delete');
    expect(deletes).toHaveLength(1);
    expect(has(deletes[0], 'eq', 'user_id', 'u1')).toBe(true);
    expect(has(deletes[0], 'eq', 'status', 'pending')).toBe(true);
    expect(has(deletes[0], 'in', 'id', ['a2'])).toBe(true);
  });

  it('an overlapping sync whose items were already queued reports and pushes nothing', async () => {
    const ids = ['n1', 'n2', 'n3', 'n4', 'n5'];
    const older = ids.flatMap((id, i) => [{ id: `old-${i}`, external_key: `canvas:${i}`, fingerprint: 'f' }, { id, external_key: `canvas:${i}`, fingerprint: 'f' }]);
    const { db, calls } = fakeDb((q) => {
      if (isPendingRead(q)) return { data: older, error: null };
      if (q.table === 'review_items' && q.op === 'insert') return { data: ids.map((id) => ({ id, kind: 'coursework_new' })), error: null };
      return byTable(base)(q);
    });
    expect(await syncCanvas(db, 'u1', fixtureFeed())).toMatchObject({ newItems: 0, changedItems: 0 });
    expect(send).not.toHaveBeenCalled();
    const removed = calls.find((c) => c.table === 'review_items' && c.op === 'delete')!;
    expect(has(removed, 'in', 'id', ids)).toBe(true);
  });

  it('asks the user to paste the link again when the saved one cannot be decrypted', async () => {
    const sealed = encrypt('https://school.instructure.com/feeds/calendars/user_abc.ics');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', Buffer.alloc(32, 9).toString('base64'));
    try {
      for (const stored of [sealed, 'not-a-ciphertext']) {
        const { db } = fakeDb(byTable({ 'user_secrets.select': { data: { canvas_feed_url_encrypted: stored }, error: null } }));
        const err = await getCanvasFeed('u1', db).catch((e: unknown) => e);
        expect(err).toBeInstanceOf(HttpError);
        expect(err).toMatchObject({ status: 400, message: expect.stringContaining('paste it in Settings') });
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('keeps a missing encryption key a server error, not a request to reconnect', async () => {
    const sealed = encrypt('https://school.instructure.com/feeds/calendars/user_abc.ics');
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', '');
    try {
      const { db } = fakeDb(byTable({ 'user_secrets.select': { data: { canvas_feed_url_encrypted: sealed }, error: null } }));
      const err = await getCanvasFeed('u1', db).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(Error);
      expect(err).not.toBeInstanceOf(HttpError);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
