import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearOutbox, compose, dequeue, enqueue, flushOutbox, isRetryable, ownedBy, startOutbox, stopOutbox, takeBack, waiting, type Queued } from './outbox';

const device = vi.hoisted(() => new Map<string, Queued>());
vi.mock('./idb', () => ({
  idbAll: async () => [...device.values()],
  idbPut: async (_store: string, q: Queued) => void device.set(q.id, q),
  idbDelete: async (_store: string, id: string) => void device.delete(id),
  idbClear: async () => device.clear(),
}));

const httpError = (status: number, message = 'Nope') => Object.assign(new Error(message), { status });

beforeEach(async () => {
  device.clear();
  await clearOutbox();
  await startOutbox('user-a');
});

describe('outbox', () => {
  it('keeps adds typed offline with when they were typed, in order', async () => {
    await enqueue('Lunch with Sam tomorrow', new Date('2026-12-18T15:00:00Z'));
    await enqueue('CS 3500 hw due friday', new Date('2026-12-18T15:01:00Z'));
    expect(waiting().map((q) => [q.text, q.typedAt, q.owner])).toEqual([
      ['Lunch with Sam tomorrow', '2026-12-18T15:00:00.000Z', 'user-a'],
      ['CS 3500 hw due friday', '2026-12-18T15:01:00.000Z', 'user-a'],
    ]);
  });

  it('sends them in order once back online and empties the queue', async () => {
    await enqueue('first');
    await enqueue('second');
    const sent: string[] = [];
    const onSent = vi.fn();
    await flushOutbox(async (q) => (sent.push(q.text), q.text.toUpperCase()), onSent, vi.fn());
    expect(sent).toEqual(['first', 'second']);
    expect(onSent).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'second' }), 'SECOND');
    expect(waiting()).toEqual([]);
  });

  it('still offline: stops and keeps everything for next time', async () => {
    await enqueue('first');
    await enqueue('second');
    const send = vi.fn(() => Promise.reject(new TypeError('Load failed')));
    await flushOutbox(send, vi.fn(), vi.fn());
    expect(send).toHaveBeenCalledTimes(1);
    expect(waiting().map((q) => q.text)).toEqual(['first', 'second']);
  });

  it('a struggling server: tries again by itself 10s later, while the app stays open', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await enqueue('first');
      const send = vi.fn().mockRejectedValueOnce(httpError(503, 'Still adding that one.')).mockResolvedValue('ok');
      const onSent = vi.fn();
      await flushOutbox(send, onSent, vi.fn());
      expect(waiting().map((q) => q.text)).toEqual(['first']);
      await vi.advanceTimersByTimeAsync(10_000);
      await vi.waitFor(() => expect(onSent).toHaveBeenCalledWith(expect.objectContaining({ text: 'first' }), 'ok'));
      expect(send).toHaveBeenCalledTimes(2);
      expect(waiting()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a server that keeps failing: waits longer each time, up to 10 minutes, and starts over once one goes', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await enqueue('first');
      const send = vi.fn(() => Promise.reject(httpError(500, 'Something went wrong.')));
      await flushOutbox(send, vi.fn(), vi.fn());
      await vi.advanceTimersByTimeAsync(600_000);
      expect(send).toHaveBeenCalledTimes(6);
      await vi.advanceTimersByTimeAsync(3_600_000);
      expect(send).toHaveBeenCalledTimes(12);
      await flushOutbox(vi.fn(async () => 'ok'), vi.fn(), vi.fn());
      await enqueue('second');
      send.mockClear();
      await flushOutbox(send, vi.fn(), vi.fn());
      await vi.advanceTimersByTimeAsync(10_000);
      expect(send).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('offline: waits for the connection instead of trying again on a timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await enqueue('first');
      const send = vi.fn(() => Promise.reject(new TypeError('Load failed')));
      await flushOutbox(send, vi.fn(), vi.fn());
      await vi.advanceTimersByTimeAsync(60_000);
      expect(send).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a sentence the server refuses leaves with its error; the rest still go', async () => {
    await enqueue('asdfgh');
    await enqueue('Lunch tomorrow');
    const onFailed = vi.fn();
    const send = (q: Queued) => (q.text === 'asdfgh' ? Promise.reject(httpError(422, 'Couldn’t tell what to add.')) : Promise.resolve('ok'));
    await flushOutbox(send, vi.fn(), onFailed);
    expect(onFailed).toHaveBeenCalledWith(expect.objectContaining({ text: 'asdfgh' }), 'Couldn’t tell what to add.');
    expect(waiting()).toEqual([]);
  });

  it('Undo takes a waiting add back before it is sent', async () => {
    const q = await enqueue('Lunch tomorrow');
    await dequeue(q.id);
    const send = vi.fn();
    await flushOutbox(send, vi.fn(), vi.fn());
    expect(send).not.toHaveBeenCalled();
  });

  it('Undo hides a waiting add at once and sends it once more, marked undone, even after a reload', async () => {
    const q = await enqueue('Lunch tomorrow');
    await takeBack(q.id);
    expect(waiting()).toEqual([]);
    stopOutbox();
    await startOutbox('user-a');
    expect(waiting()).toEqual([]);
    const onSent = vi.fn();
    const send = vi.fn(async (_q: Queued) => 'ok');
    await flushOutbox(send, onSent, vi.fn());
    expect(send.mock.calls).toEqual([[{ ...q, undone: true }]]);
    expect(onSent).not.toHaveBeenCalled();
    expect(device.size).toBe(0);
  });

  it.each([['goes in', () => Promise.resolve('ok')], ['is refused', () => Promise.reject(httpError(422))]])(
    'Undo while a waiting add is being sent: if it %s, nothing is said and an add is taken back',
    async (_what, answer) => {
      const q = await enqueue('Lunch tomorrow');
      const seen: (boolean | undefined)[] = [];
      const said = vi.fn();
      await flushOutbox(async (sending) => {
        seen.push(sending.undone);
        if (!sending.undone) await takeBack(q.id);
        return sending.undone ? 'taken back' : answer();
      }, said, said);
      expect(seen).toEqual([undefined, true]);
      expect(said).not.toHaveBeenCalled();
      expect(device.size).toBe(0);
    },
  );

  it('belongs to one user: sign-out drops it', async () => {
    await enqueue('Lunch tomorrow');
    await clearOutbox();
    expect(waiting()).toEqual([]);
    await expect(enqueue('anything')).rejects.toThrow('Not signed in');
  });

  it('a session that ends by itself keeps the adds on the device, sent only once the same user is back', async () => {
    await enqueue('Lunch tomorrow');
    stopOutbox();
    expect(waiting()).toEqual([]);
    expect([...device.values()].map((q) => q.text)).toEqual(['Lunch tomorrow']);
    const sent: string[] = [];
    const send = async (q: Queued) => void sent.push(`${q.owner}: ${q.text}`);
    await startOutbox('user-b');
    await flushOutbox(send, vi.fn(), vi.fn());
    expect(sent).toEqual([]);
    stopOutbox();
    await startOutbox('user-a');
    await flushOutbox(send, vi.fn(), vi.fn());
    expect(sent).toEqual(['user-a: Lunch tomorrow']);
  });

  it('signing out drops only that user’s adds from the device', async () => {
    await enqueue('A’s lunch');
    stopOutbox();
    await startOutbox('user-b');
    await enqueue('B’s lunch');
    await clearOutbox();
    expect([...device.values()].map((q) => q.text)).toEqual(['A’s lunch']);
  });

  it('an add still on its way at sign-out never waits under the next user, and is dropped', async () => {
    const q = compose('A’s lunch');
    await clearOutbox();
    await startOutbox('user-b');
    const b = compose('B’s lunch');
    await enqueue(q);
    await enqueue(b);
    expect(waiting()).toEqual([b]);
    expect([...device.values()]).toEqual([b]);
  });

  it('an add still on its way when the session ends by itself waits for its own user, whoever signs in and out meanwhile', async () => {
    const q = compose('A’s lunch');
    stopOutbox();
    await startOutbox('user-b');
    await clearOutbox();
    await startOutbox('user-b');
    await enqueue(q);
    expect(waiting()).toEqual([]);
    await startOutbox('user-a');
    expect(waiting()).toEqual([q]);
  });

  it('an answer that lands after its user left is told to no one', async () => {
    const onSent = vi.fn();
    const onFailed = vi.fn();
    const leave = async () => {
      stopOutbox();
      await startOutbox('user-b');
    };
    await enqueue('A’s lunch');
    await flushOutbox(leave, onSent, onFailed);
    await startOutbox('user-a');
    await enqueue('A’s dinner');
    await flushOutbox(async () => (await leave(), Promise.reject(httpError(422, 'Couldn’t tell what to add.'))), onSent, onFailed);
    expect(onSent).not.toHaveBeenCalled();
    expect(onFailed).not.toHaveBeenCalled();
    expect(device.size).toBe(0);
  });

  it('loads only the signed-in user’s adds from the device, oldest first', () => {
    const q = (id: string, owner: string, typedAt: string): Queued => ({ id, owner, text: id, typedAt });
    const all = [q('b2', 'user-b', '2026-12-18T15:00:00Z'), q('a2', 'user-a', '2026-12-18T15:02:00Z'), q('a1', 'user-a', '2026-12-18T15:01:00Z')];
    expect(ownedBy(all, 'user-a').map((x) => x.id)).toEqual(['a1', 'a2']);
    expect(ownedBy(all, 'user-c')).toEqual([]);
  });

  it('tries again later on network errors, an expired session or a struggling server', () => {
    expect(isRetryable(new TypeError('Failed to fetch'))).toBe(true);
    expect([401, 408, 429, 500, 503].every((s) => isRetryable(httpError(s)))).toBe(true);
    expect([400, 422].some((s) => isRetryable(httpError(s)))).toBe(false);
  });
});
