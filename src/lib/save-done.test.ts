import { beforeEach, describe, expect, it, vi } from 'vitest';
import { saveDone, sendMark, sentAs } from './save-done';
import { composeMark, startMarks, stopMarks, waitingMarks, type DoneChange } from './waiting-marks';

const server = vi.hoisted(() => ({ user: 'user-a', isOnline: true, writes: [] as unknown[], answer: { status: 204, error: null as { code: string } | null } }));
vi.mock('./idb', () => ({ idbAll: async () => [], idbPut: async () => {}, idbDelete: async () => {} }));
vi.mock('./online', () => ({ isOnline: () => server.isOnline, isNetworkError: (e: unknown) => e instanceof TypeError }));
vi.mock('./supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: server.user } } } }) },
    from: (table: string) => ({ update: (row: object) => ({ eq: async (_c: string, id: string) => (server.writes.push([table, id, row]), server.answer) }) }),
  },
}));

const change: DoneChange = { key: 'coursework:1', title: 'Essay', target: { kind: 'coursework', courseworkId: '1' }, done: true };

beforeEach(async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('document', { querySelector: () => null });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia }));
  Object.assign(server, { user: 'user-a', isOnline: true, writes: [], answer: { status: 204, error: null } });
  stopMarks();
  await startMarks('user-a');
});

describe('saveDone', () => {
  it('online: saves now and nothing waits', async () => {
    await saveDone(change);
    expect(server.writes).toHaveLength(1);
    expect(waitingMarks().size).toBe(0);
  });

  it('offline: waits without asking the server', async () => {
    server.isOnline = false;
    await saveDone(change);
    expect(server.writes).toEqual([]);
    expect(waitingMarks().get('coursework:1')).toEqual({ done: true, isWaiting: true });
  });

  it('a connection that drops on the way: waits instead of failing', async () => {
    server.answer = { status: 0, error: { code: '' } };
    await saveDone(change);
    expect(waitingMarks().get('coursework:1')?.isWaiting).toBe(true);
  });

  it('a server error while online fails so it can say so', async () => {
    server.answer = { status: 500, error: { code: 'XX000' } };
    await expect(saveDone(change)).rejects.toThrow();
    expect(waitingMarks().size).toBe(0);
  });
});

describe('sendMark', () => {
  it('records when it was marked, not when it was sent', async () => {
    await sendMark(composeMark(change, new Date('2026-12-26T20:00:00Z')));
    expect(server.writes).toEqual([['coursework', '1', { is_completed: true, completed_at: '2026-12-26T20:00:00.000Z' }]]);
  });

  it('never writes while signed in as someone else', async () => {
    const mark = composeMark(change);
    server.user = 'user-b';
    expect(await sendMark(mark)).toBe('later');
    expect(server.writes).toEqual([]);
  });
});

it.each([
  [204, undefined, 'saved'],
  [409, '23505', 'saved'],
  [409, '23503', 'saved'],
  [500, undefined, 'later'],
  [413, undefined, 'refused'],
  [0, '', 'unreachable'],
  [401, 'PGRST301', 'later'],
  [503, 'PGRST002', 'later'],
  [403, '42501', 'refused'],
  [400, '22P02', 'refused'],
])('an answer of %i %s counts as %s', (status, code, sent) => {
  expect(sentAs(status, code)).toBe(sent);
});
