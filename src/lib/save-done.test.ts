import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MarkRefused, saveDone, saveWaitingMarks, sendMark, sentAs } from './save-done';
import { composeMark, saveInOrder, startMarks, stopMarks, waitingMarks, type DoneChange } from './waiting-marks';

const server = vi.hoisted(() => ({ user: 'user-a', isOnline: true, writes: [] as unknown[], answer: { status: 204, error: null as { code: string } | null }, held: null as Promise<void> | null }));
const device = vi.hoisted(() => new Map<string, { id: string; done: boolean }>());
vi.mock('./idb', () => ({
  idbAll: async () => [...device.values()],
  idbRead: async () => [...device.values()],
  idbPut: async (_store: string, m: { id: string; done: boolean }) => (device.set(m.id, m), m.id),
  idbDelete: async (_store: string, id: string) => void device.delete(id),
  idbDeleteIf: async (_store: string, id: string, test: (m: unknown) => boolean) => void (device.has(id) && test(device.get(id)) && device.delete(id)),
}));
vi.mock('./online', () => ({ isOnline: () => server.isOnline, isNetworkError: (e: unknown) => e instanceof TypeError }));
vi.mock('./supabase', () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: { user: { id: server.user } } } }) },
    from: (table: string) => ({ update: (row: object) => ({ eq: async (_c: string, id: string) => (server.writes.push([table, id, row]), await server.held, server.answer) }) }),
  },
}));

const change: DoneChange = { key: 'coursework:1', title: 'Essay', target: { kind: 'coursework', courseworkId: '1' }, done: true };

beforeEach(async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('document', { querySelector: () => null });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia }));
  Object.assign(server, { user: 'user-a', isOnline: true, writes: [], answer: { status: 204, error: null }, held: null });
  device.clear();
  stopMarks();
  await startMarks('user-a');
});

describe('saveDone', () => {
  it('online: saves now and nothing waits', async () => {
    await saveDone(change)();
    expect(server.writes).toHaveLength(1);
    expect(waitingMarks().size).toBe(0);
  });

  it('offline: waits without asking the server', async () => {
    server.isOnline = false;
    await saveDone(change)();
    expect(server.writes).toEqual([]);
    expect(waitingMarks().get('coursework:1')).toEqual({ done: true });
  });

  it('a connection that drops on the way: waits instead of failing', async () => {
    server.answer = { status: 0, error: { code: '' } };
    await saveDone(change)();
    expect(waitingMarks().get('coursework:1')).toEqual({ done: true });
  });

  it('is on the device while its save is on the way, without being sent twice', async () => {
    let answer = () => {};
    server.held = new Promise((resolve) => (answer = resolve));
    const saving = saveDone(change)();
    await vi.waitFor(() => expect(server.writes).toHaveLength(1));
    expect([...device.values()].map((m) => m.done)).toEqual([true]);
    await saveWaitingMarks();
    expect(waitingMarks().size).toBe(0);
    expect(server.writes).toHaveLength(1);
    answer();
    await saving;
    expect(device.size).toBe(0);
  });

  it('a second tap is on the device before the first one is answered, and outlives it', async () => {
    server.answer = { status: 0, error: { code: '' } };
    const first = saveDone(change);
    const second = saveDone({ ...change, done: false });
    await first();
    expect([...device.values()].map((m) => m.done)).toEqual([false]);
    await second();
    expect(waitingMarks().get('coursework:1')).toEqual({ done: false });
  });

  it('a tap shows at once while an older one is still on its way, and the last one saves', async () => {
    server.isOnline = false;
    await saveDone(change)();
    server.isOnline = true;
    let answer = () => {};
    server.held = new Promise((resolve) => (answer = resolve));
    const flushing = saveWaitingMarks();
    await vi.waitFor(() => expect(server.writes).toHaveLength(1));
    const tapped = saveInOrder(change.key, saveDone({ ...change, done: false }));
    expect(waitingMarks().get('coursework:1')).toEqual({ done: false });
    answer();
    await Promise.all([flushing, tapped]);
    expect(server.writes.map((w) => (w as [string, string, { is_completed: boolean }])[2].is_completed)).toEqual([true, false]);
    expect(device.size).toBe(0);
  });

  it('one another tab is sending is left to that tab', async () => {
    const mark = composeMark(change);
    device.set(mark.id, mark);
    const held = [{ name: `penciled-mark:other-tab:${mark.id}@${mark.markedAt}` }];
    vi.stubGlobal('navigator', { locks: { query: async () => ({ held }), request: async (_n: string, a: unknown, b?: () => unknown) => (typeof a === 'function' ? a() : b?.()) } });
    await saveWaitingMarks();
    vi.stubGlobal('navigator', undefined);
    expect(server.writes).toEqual([]);
    expect(waitingMarks().size).toBe(0);
    expect(device.size).toBe(1);
  });

  it('a refusal is told apart from a bad connection, and isn’t kept', async () => {
    server.answer = { status: 403, error: { code: '42501' } };
    await expect(saveDone(change)()).rejects.toBeInstanceOf(MarkRefused);
    expect(device.size).toBe(0);
  });

  it('a server error while online fails so it can say so', async () => {
    server.answer = { status: 500, error: { code: 'XX000' } };
    await expect(saveDone(change)()).rejects.toThrow();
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
