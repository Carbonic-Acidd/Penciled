import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearOutbox, dequeue, enqueue, flushOutbox, isRetryable, ownedBy, startOutbox, waiting, type Queued } from './outbox';

const httpError = (status: number, message = 'Nope') => Object.assign(new Error(message), { status });

beforeEach(async () => {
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

  it('belongs to one user: sign-out drops it', async () => {
    await enqueue('Lunch tomorrow');
    await clearOutbox();
    expect(waiting()).toEqual([]);
    await expect(enqueue('anything')).rejects.toThrow('Not signed in');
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
