import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cancel, clearOutbox, dequeue, enqueue, flushOutbox, isRetryable, isWaiting, startOutbox, waiting, type Queued } from './outbox';

const httpError = (status: number, message = 'Nope') => Object.assign(new Error(message), { status });

beforeEach(async () => {
  await clearOutbox();
  await startOutbox('user-a');
});

describe('outbox', () => {
  it('keeps adds typed offline with when they were typed, in order', async () => {
    await enqueue('Lunch with Sam tomorrow', { typedAt: new Date('2026-12-18T15:00:00Z') });
    await enqueue('CS 3500 hw due friday', { typedAt: new Date('2026-12-18T15:01:00Z') });
    expect(waiting().map((q) => [q.text, q.typedAt, q.owner])).toEqual([
      ['Lunch with Sam tomorrow', '2026-12-18T15:00:00.000Z', 'user-a'],
      ['CS 3500 hw due friday', '2026-12-18T15:01:00.000Z', 'user-a'],
    ]);
  });

  it('a sentence whose send dropped waits under the id it was sent with, so its retry is the same request', async () => {
    const q = await enqueue('Lunch tomorrow', { typedAt: new Date('2026-12-18T15:00:00Z'), id: 'f1e2d3c4-0000-4000-8000-000000000001' });
    expect(q).toMatchObject({ id: 'f1e2d3c4-0000-4000-8000-000000000001', typedAt: '2026-12-18T15:00:00.000Z' });
    const ids: string[] = [];
    await flushOutbox(async (sent) => ids.push(sent.id), vi.fn(), vi.fn());
    expect(ids).toEqual(['f1e2d3c4-0000-4000-8000-000000000001']);
  });

  it('notes when a send was first tried, so a later Undo knows the server may have it', async () => {
    await enqueue('Lunch tomorrow');
    await flushOutbox(() => Promise.reject(new TypeError('Load failed')), vi.fn(), vi.fn());
    expect(waiting()[0].sentAt).toEqual(expect.any(String));
  });

  it('Undo on an add never sent drops it; on one that may have gone in, it waits to be taken back', async () => {
    const unsent = await enqueue('never sent');
    const sent = await enqueue('lost answer', { sentAt: new Date() });
    expect(await cancel(unsent.id)).toBe('dropped');
    expect(await cancel(sent.id)).toBe('taking-back');
    expect(waiting().map((q) => [q.text, isWaiting(q)])).toEqual([['lost answer', false]]);
  });

  it('a waiting take-back runs instead of a send and stays until it can be done, without holding up the adds after it', async () => {
    const q = await enqueue('lost answer', { sentAt: new Date() });
    await enqueue('next');
    await cancel(q.id);
    const send = vi.fn(async () => 'ok');
    const takeBack = vi.fn<(q: Queued) => Promise<'done' | 'later'>>().mockResolvedValueOnce('later').mockResolvedValueOnce('done');
    await flushOutbox(send, vi.fn(), vi.fn(), takeBack);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ text: 'next' }));
    expect(waiting().map((w) => [w.text, isWaiting(w)])).toEqual([['lost answer', false]]);
    await flushOutbox(send, vi.fn(), vi.fn(), takeBack);
    expect(takeBack).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledTimes(1);
    expect(waiting()).toEqual([]);
  });

  it('an Undo pressed while its send is on the way takes it back instead of announcing it', async () => {
    const q = await enqueue('in flight');
    const onSent = vi.fn();
    const takeBack = vi.fn(async () => 'done' as const);
    await flushOutbox(async () => (await cancel(q.id), 'ok'), onSent, vi.fn(), takeBack);
    expect(onSent).not.toHaveBeenCalled();
    expect(takeBack).toHaveBeenCalledWith(expect.objectContaining({ id: q.id, takeBack: true }));
    expect(waiting()).toEqual([]);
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

  it('tries again later on network errors, an expired session or a struggling server', () => {
    expect(isRetryable(new TypeError('Failed to fetch'))).toBe(true);
    expect([401, 408, 429, 500, 503].every((s) => isRetryable(httpError(s)))).toBe(true);
    expect([400, 422].some((s) => isRetryable(httpError(s)))).toBe(false);
  });
});
