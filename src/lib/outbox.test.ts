import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearOutbox, compose, dequeue, enqueue, flushOutbox, handedBack, holdBack, isRetryable, isStuck, letGo, notIn, ownedBy, putBackWaiting, removeWaiting, rewrite, sendNow, startOutbox, stopOutbox, takeBack, waiting, type Queued } from './outbox';

const device = vi.hoisted(() => new Map<string, Queued>());
const broken = vi.hoisted(() => ({ reads: false, writes: false }));
vi.mock('./idb', () => ({
  idbRead: async () => (broken.reads ? undefined : [...device.values()]),
  idbPut: async (_store: string, ...all: Queued[]) => !broken.writes && all.every((q) => device.set(q.id, q)),
  idbDelete: async (_store: string, id: string) => !broken.writes && (device.delete(id), true),
  idbClear: async () => device.clear(),
}));

const httpError = (status: number, message = 'Nope') => Object.assign(new Error(message), { status });

beforeEach(async () => {
  Object.assign(broken, { reads: false, writes: false });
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
    expect(send.mock.calls).toEqual([[{ id: q.id, owner: q.owner, text: q.text, typedAt: q.typedAt, undone: true }]]);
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

  it('an add being sent is on the device before it leaves, so a reload sends it again under the same id', async () => {
    const q = compose('Lunch tomorrow', new Date('2026-12-18T15:00:00Z'));
    void sendNow(q, () => new Promise(() => {}));
    await vi.waitFor(() => expect([...device.values()]).toEqual([q]));
    stopOutbox();
    await startOutbox('user-a');
    const list = [...device.values()];
    vi.resetModules();
    const reloaded = await import('./outbox');
    await reloaded.startOutbox('user-a');
    const send = vi.fn(async (_q: Queued) => 'ok');
    await reloaded.flushOutbox(send, vi.fn(), vi.fn());
    expect(send.mock.calls).toEqual([list]);
    expect(device.size).toBe(0);
  });

  it('an add being sent is not waiting, and is not sent a second time by a flush', async () => {
    let answer = (_: string) => {};
    const q = compose('Lunch tomorrow');
    const sent = sendNow(q, () => new Promise<string>((r) => (answer = r)));
    await vi.waitFor(() => expect(device.size).toBe(1));
    expect(waiting()).toEqual([]);
    const again = vi.fn();
    await flushOutbox(again, vi.fn(), vi.fn());
    expect(again).not.toHaveBeenCalled();
    answer('ok');
    expect(await sent).toBe('ok');
    expect(device.size).toBe(0);
  });

  it('an add the server answers with an error leaves the device; one that never reached it waits there', async () => {
    await expect(sendNow(compose('asdfgh'), () => Promise.reject(httpError(422)))).rejects.toThrow('Nope');
    expect(device.size).toBe(0);
    const q = compose('Lunch tomorrow');
    await expect(sendNow(q, () => Promise.reject(new TypeError('Load failed')))).rejects.toThrow('Load failed');
    await enqueue(q);
    expect(waiting()).toEqual([q]);
    expect([...device.values()]).toEqual([q]);
  });

  it('an add still being sent when its user leaves goes with them: dropped at sign-out, off the device once it goes in', async () => {
    const answers: ((result: string) => void)[] = [];
    const send = () => new Promise<string>((r) => answers.push(r));
    const dropped = sendNow(compose('A’s lunch'), send);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    await clearOutbox();
    expect(device.size).toBe(0);
    answers[0]('ok');
    await dropped;
    await startOutbox('user-a');
    const kept = sendNow(compose('A’s dinner'), send);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    stopOutbox();
    expect(device.size).toBe(1);
    answers[1]('ok');
    await kept;
    expect(device.size).toBe(0);
  });

  it('one the server keeps failing on is set aside after 3 tries, and the rest go in', async () => {
    const stuck = await enqueue('first');
    await enqueue('second');
    const sent: string[] = [];
    const send = async (q: Queued) => (q.text === 'first' ? Promise.reject(httpError(500, 'Something went wrong')) : void sent.push(q.text));
    const onStuck = vi.fn();
    const flush = () => flushOutbox(send, vi.fn(), vi.fn(), onStuck);
    await flush();
    await flush();
    expect(sent).toEqual([]);
    expect(onStuck).not.toHaveBeenCalled();
    await flush();
    expect(sent).toEqual(['second']);
    expect(onStuck.mock.calls).toEqual([[expect.objectContaining({ id: stuck.id }), 'Something went wrong']]);
    expect(waiting().map((q) => [q.text, isStuck(q)])).toEqual([['first', true]]);
    expect(handedBack().map((q) => q.text)).toEqual(['first']);

    await enqueue('third');
    await flush();
    expect(sent).toEqual(['second', 'third']);
    expect(onStuck).toHaveBeenCalledTimes(1);
    expect(waiting().map((q) => q.text)).toEqual(['first']);
  });

  it('one the server refuses is handed back: kept on the device with its error, never sent again, until taken out', async () => {
    const q = await enqueue('asdfgh');
    await flushOutbox(() => Promise.reject(httpError(422, 'Couldn’t tell what to add.')), vi.fn(), vi.fn());
    stopOutbox();
    await startOutbox('user-a');
    expect(handedBack().map((x) => [x.id, x.refused])).toEqual([[q.id, true]]);
    expect(handedBack()[0].error).toBe('Couldn’t tell what to add.');
    expect(waiting()).toEqual([]);
    const again = vi.fn();
    await flushOutbox(again, vi.fn(), vi.fn());
    expect(again).not.toHaveBeenCalled();
    await dequeue(q.id);
    expect(handedBack()).toEqual([]);
    expect(device.size).toBe(0);
  });

  it('counts tries across reloads, and a set-aside add still goes in by itself once the server is well', async () => {
    await enqueue('first');
    const failing = () => Promise.reject(httpError(500));
    for (let i = 0; i < 3; i++) {
      stopOutbox();
      await startOutbox('user-a');
      await flushOutbox(failing, vi.fn(), vi.fn());
    }
    expect(waiting().map(isStuck)).toEqual([true]);
    const onSent = vi.fn();
    await flushOutbox(async () => 'ok', onSent, vi.fn());
    expect(onSent).toHaveBeenCalledTimes(1);
    expect(device.size).toBe(0);
  });

  it.each([401, 408, 429, 503])('a %i is about the connection, the session or a busy server, not the sentence: nothing is set aside', async (status) => {
    await enqueue('first');
    await enqueue('second');
    const send = vi.fn(() => Promise.reject(httpError(status)));
    for (let i = 0; i < 5; i++) await flushOutbox(send, vi.fn(), vi.fn());
    expect(send).toHaveBeenCalledTimes(5);
    expect(waiting().map(isStuck)).toEqual([false, false]);
  });

  it('an Undo that keeps failing lets the rest go in too, without a word', async () => {
    const q = await enqueue('first');
    await takeBack(q.id);
    await enqueue('second');
    const onStuck = vi.fn();
    const onSent = vi.fn();
    for (let i = 0; i < 3; i++) await flushOutbox((x) => (x.undone ? Promise.reject(new Error('Still adding that one.')) : Promise.resolve('ok')), onSent, vi.fn(), onStuck);
    expect(onSent.mock.calls.map(([x]) => (x as Queued).text)).toEqual(['second']);
    expect(onStuck).not.toHaveBeenCalled();
    expect([...device.values()].map((x) => x.id)).toEqual([q.id]);
  });

  it('one taken out while it was being sent stays out when that send fails', async () => {
    const q = await enqueue('first');
    await flushOutbox(async () => (await dequeue(q.id), Promise.reject(httpError(500))), vi.fn(), vi.fn());
    expect(waiting()).toEqual([]);
    expect(device.size).toBe(0);
  });

  it('a set-aside add cannot be brought back while it is being sent again, so it never goes in twice', async () => {
    await enqueue('first');
    for (let i = 0; i < 3; i++) await flushOutbox(() => Promise.reject(httpError(500)), vi.fn(), vi.fn());
    expect(handedBack()).toHaveLength(1);
    const offered: number[] = [];
    await flushOutbox(async () => (offered.push(handedBack().length), Promise.reject(httpError(500))), vi.fn(), vi.fn());
    expect(offered).toEqual([0]);
    expect(handedBack()).toHaveLength(1);
  });

  it('one another tab took out while it was being sent does not come back when that send fails', async () => {
    const q = await enqueue('first');
    await flushOutbox(async () => (device.delete(q.id), Promise.reject(httpError(422))), vi.fn(), vi.fn());
    expect(handedBack()).toEqual([]);
    expect(device.size).toBe(0);
  });

  it('sign-out counts every add that has not gone in: waiting, set aside and refused, each once', async () => {
    await enqueue('refused');
    await flushOutbox(() => Promise.reject(httpError(422)), vi.fn(), vi.fn());
    await enqueue('set aside');
    for (let i = 0; i < 3; i++) await flushOutbox(() => Promise.reject(httpError(500)), vi.fn(), vi.fn());
    await enqueue('waiting');
    expect(notIn()).toHaveLength(3);
  });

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
    expect(waiting()).toEqual([{ ...b, neverSent: true }]);
    expect([...device.values()]).toEqual([{ ...b, neverSent: true }]);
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
    expect(waiting()).toEqual([{ ...q, neverSent: true }]);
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

describe('fixing what is waiting', () => {
  const at = (minute: number) => new Date(Date.UTC(2026, 11, 18, 15, minute));
  const offline = () => Promise.reject(new TypeError('Load failed'));
  const texts = () => waiting().map((q) => q.text);
  const sentBy = async () => {
    const sent: [string, string, boolean][] = [];
    await flushOutbox(async (q) => void sent.push([q.id, q.text, !!q.undone]), vi.fn(), vi.fn());
    return sent;
  };

  it('new words keep the add’s id, time and place when it never left the device', async () => {
    const first = await enqueue('lunch noon', at(0));
    await enqueue('second', at(1));
    expect(await rewrite(first.id, 'Lunch at 1pm')).toMatchObject({ kind: 'saved', add: { id: first.id, typedAt: first.typedAt } });
    expect(texts()).toEqual(['Lunch at 1pm', 'second']);
    expect(device.get(first.id)).toMatchObject({ text: 'Lunch at 1pm', typedAt: first.typedAt });
  });

  it('new words for one that may have gone in take the old one back and go under a new id', async () => {
    const q = compose('lunch noon', at(0));
    await expect(sendNow(q, offline)).rejects.toThrow();
    await enqueue(q);
    await enqueue('second', at(1));
    await rewrite(q.id, 'Lunch at 1pm');
    expect(texts()).toEqual(['Lunch at 1pm', 'second']);
    const fixedId = waiting()[0].id;
    expect(fixedId).not.toBe(q.id);
    stopOutbox();
    await startOutbox('user-a');
    expect(texts()).toEqual(['Lunch at 1pm', 'second']);
    expect(await sentBy()).toEqual([[q.id, 'lunch noon', true], [fixedId, 'Lunch at 1pm', false], [expect.any(String), 'second', false]]);
  });

  it('the old words are never on the device beside the new ones without being taken back', async () => {
    const q = compose('lunch noon', at(0));
    await expect(sendNow(q, offline)).rejects.toThrow();
    await enqueue(q);
    const rewritten = rewrite(q.id, 'Lunch at 1pm');
    while (device.size < 2) await Promise.resolve();
    expect(device.get(q.id)?.undone).toBe(true);
    await rewritten;
  });

  it('a retry that dropped, and an add saved before this version, both count as maybe sent', async () => {
    const q = await enqueue('lunch noon', at(0));
    await flushOutbox(offline, vi.fn(), vi.fn());
    device.set('old', { id: 'old', owner: 'user-a', text: 'old add', typedAt: at(1).toISOString() });
    stopOutbox();
    await startOutbox('user-a');
    await rewrite(q.id, 'Lunch at 1pm');
    await rewrite('old', 'fixed old add');
    expect(texts()).toEqual(['Lunch at 1pm', 'fixed old add']);
    expect(device.get(q.id)?.undone).toBe(true);
    expect(device.get('old')?.undone).toBe(true);
  });

  it('removing one that never left forgets it; Undo puts it back in its place', async () => {
    const first = await enqueue('first', at(0));
    await enqueue('second', at(1));
    const removed = await removeWaiting(first.id);
    expect(texts()).toEqual(['second']);
    expect(device.has(first.id)).toBe(false);
    if (removed.kind === 'saved') await putBackWaiting(removed.add);
    expect(texts()).toEqual(['first', 'second']);
    expect((await sentBy()).map(([id, text]) => [id === first.id, text])).toEqual([[true, 'first'], [false, 'second']]);
  });

  it('removing one that may have gone in still tells the server; Undo adds it again under a new id', async () => {
    const q = compose('lunch', at(0));
    await expect(sendNow(q, offline)).rejects.toThrow();
    await enqueue(q);
    const removed = await removeWaiting(q.id);
    expect(texts()).toEqual([]);
    expect(device.get(q.id)?.undone).toBe(true);
    if (removed.kind === 'saved') await putBackWaiting(removed.add);
    const [again] = waiting();
    expect(again.id).not.toBe(q.id);
    expect(await sentBy()).toEqual([[q.id, 'lunch', true], [again.id, 'lunch', false]]);
  });

  it('Undo after the server was told to drop it waits as a new add', async () => {
    const q = compose('lunch', at(0));
    await expect(sendNow(q, offline)).rejects.toThrow();
    await enqueue(q);
    const removed = await removeWaiting(q.id);
    await sentBy();
    if (removed.kind === 'saved') await putBackWaiting(removed.add);
    expect(texts()).toEqual(['lunch']);
    expect(waiting()[0].id).not.toBe(q.id);
  });

  it('one on its way can’t be changed, and one that went in is gone', async () => {
    const q = await enqueue('lunch', at(0));
    let answer = () => {};
    const send = vi.fn(() => new Promise<void>((resolve) => (answer = resolve)));
    const sent = flushOutbox(send, vi.fn(), vi.fn());
    await vi.waitFor(() => expect(send).toHaveBeenCalled());
    expect(device.get(q.id)?.neverSent).toBeUndefined();
    expect(holdBack(q.id)).toBe(false);
    expect(await rewrite(q.id, 'dinner')).toEqual({ kind: 'sending' });
    expect(await removeWaiting(q.id)).toEqual({ kind: 'sending' });
    answer();
    await sent;
    expect(await rewrite(q.id, 'dinner')).toEqual({ kind: 'gone' });
    expect(device.size).toBe(0);
  });

  it('one being fixed is not sent until it’s let go', async () => {
    const q = await enqueue('lunch', at(0));
    await enqueue('second', at(1));
    expect(holdBack(q.id)).toBe(true);
    expect((await sentBy()).map(([, text]) => text)).toEqual(['second']);
    await rewrite(q.id, 'dinner');
    letGo(q.id);
    expect((await sentBy()).map(([, text]) => text)).toEqual(['dinner']);
  });

  it('one that another tab already sent, or removed, can’t be removed here', async () => {
    const sent = await enqueue('lunch', at(0));
    const removed = await enqueue('second', at(1));
    device.delete(sent.id);
    device.set(removed.id, { ...removed, undone: true });
    expect(await removeWaiting(sent.id)).toEqual({ kind: 'gone' });
    expect(await removeWaiting(removed.id)).toEqual({ kind: 'gone' });
    expect(texts()).toEqual([]);
    expect(device.get(removed.id)?.undone).toBe(true);
    device.delete(removed.id);
    expect(device.size).toBe(0);
  });

  it('Undo after a taking back whose answer was lost doesn’t reuse the id the server already answered', async () => {
    const q = compose('lunch', at(0));
    await expect(sendNow(q, offline)).rejects.toThrow();
    await enqueue(q);
    const removed = await removeWaiting(q.id);
    await flushOutbox(offline, vi.fn(), vi.fn());
    if (removed.kind === 'saved') await putBackWaiting(removed.add);
    expect(waiting().map((x) => [x.text, x.id === q.id])).toEqual([['lunch', false]]);
  });

  it('a device that can’t be read doesn’t count as already sent', async () => {
    const q = await enqueue('lunch', at(0));
    await enqueue('second', at(1));
    broken.reads = true;
    expect(await rewrite(q.id, 'dinner')).toMatchObject({ kind: 'saved', add: { id: q.id } });
    expect(texts()).toEqual(['dinner', 'second']);
    vi.stubGlobal('indexedDB', {});
    try {
      expect((await sentBy()).map(([, text]) => text)).toEqual(['dinner', 'second']);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a change the device can’t keep is reported and changes nothing', async () => {
    const neverSent = await enqueue('lunch', at(0));
    const maybeSent = compose('second', at(1));
    await expect(sendNow(maybeSent, offline)).rejects.toThrow();
    await enqueue(maybeSent);
    const removed = await removeWaiting((await enqueue('third', at(2))).id);
    broken.writes = true;
    for (const { id } of [neverSent, maybeSent]) {
      expect(await rewrite(id, 'dinner')).toEqual({ kind: 'failed' });
      expect(await removeWaiting(id)).toEqual({ kind: 'failed' });
    }
    expect(removed.kind === 'saved' && await putBackWaiting(removed.add)).toBeUndefined();
    expect(texts()).toEqual(['lunch', 'second']);
  });

  describe('while another tab holds the outbox', () => {
    let otherTabDone = () => {};
    beforeEach(() => {
      const holding = new Set<string>();
      const inLine = new Map<string, (() => void)[]>();
      const request = async (name: string, ...rest: unknown[]) => {
        const work = rest.at(-1) as (lock: object | null) => Promise<unknown>;
        if (holding.has(name)) {
          if (rest.length > 1) return work(null);
          await new Promise<void>((resolve) => inLine.set(name, [...(inLine.get(name) ?? []), resolve]));
        }
        holding.add(name);
        try {
          return await work({});
        } finally {
          const next = inLine.get(name)?.shift();
          if (!next) holding.delete(name);
          next?.();
        }
      };
      vi.stubGlobal('navigator', { locks: { request, query: async () => ({ held: [...holding].map((name) => ({ name })) }) } });
      vi.stubGlobal('indexedDB', {});
      void request('penciled-outbox', () => new Promise<void>((resolve) => (otherTabDone = resolve)));
    });
    afterEach(() => vi.unstubAllGlobals());

    it('a change waits its turn and is kept, with this tab’s own send in line too', async () => {
      const [first, second, third] = [await enqueue('first', at(0)), await enqueue('second', at(1)), await enqueue('third', at(2))];
      const changes = Promise.all([rewrite(first.id, 'dinner'), removeWaiting(second.id)]);
      const undo = takeBack(third.id);
      expect(texts()).toEqual(['first', 'second']);
      const sent = sentBy();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(device.get(third.id)?.undone).toBeUndefined();
      otherTabDone();
      expect((await changes).map((c) => c.kind)).toEqual(['saved', 'saved']);
      await undo;
      expect([...(await sent), ...(await sentBy())].map(([, text, undone]) => [text, undone])).toEqual(expect.arrayContaining([['dinner', false], ['third', true]]));
      expect(device.size).toBe(0);
    });

    it('one that went in meanwhile is taken back for its new words or its Undo, and can’t be removed', async () => {
      const [first, second, third] = [await enqueue('first', at(0)), await enqueue('second', at(1)), await enqueue('third', at(2))];
      const changes = Promise.all([rewrite(first.id, 'dinner'), removeWaiting(second.id)]);
      const undo = takeBack(third.id);
      device.clear();
      otherTabDone();
      expect((await changes).map((c) => c.kind)).toEqual(['saved', 'gone']);
      await undo;
      expect(texts()).toEqual(['dinner']);
      expect((await sentBy()).map(([id, text, undone]) => [id === first.id, text, undone])).toEqual([[true, 'first', true], [false, 'dinner', false], [false, 'third', true]]);
    });

    it('one the server refused meanwhile is taken back too', async () => {
      const q = await enqueue('lunch', at(0));
      const changing = rewrite(q.id, 'dinner');
      device.set(q.id, { id: q.id, owner: q.owner, text: q.text, typedAt: q.typedAt, refused: true, error: 'Nope' });
      otherTabDone();
      await changing;
      expect((await sentBy()).map(([, text, undone]) => [text, undone])).toEqual([['lunch', true], ['dinner', false]]);
      expect(device.size).toBe(0);
    });

    it('one being fixed stays in the list when another tab sends it, until it’s let go', async () => {
      const q = await enqueue('lunch', at(0));
      holdBack(q.id);
      device.clear();
      otherTabDone();
      expect(await sentBy()).toEqual([]);
      expect(texts()).toEqual(['lunch']);
      letGo(q.id);
      expect(await sentBy()).toEqual([]);
      expect(texts()).toEqual([]);
    });
  });
});
