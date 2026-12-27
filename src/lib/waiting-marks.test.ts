import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearMarks, composeMark, dismissRefused, flushMarks, marksNotIn, onRefused, refusedMarks, startMarks, stopMarks, waitingMarks, waitToSave, type Sent, type WaitingMark } from './waiting-marks';

const device = vi.hoisted(() => new Map<string, { id: string }>());
const broken = vi.hoisted(() => ({ reads: false, writes: false }));
vi.mock('./idb', () => ({
  idbAll: async () => (broken.reads ? [] : [...device.values()]),
  idbRead: async () => (broken.reads ? undefined : [...device.values()]),
  idbPut: async (_store: string, m: { id: string }) => (broken.writes ? undefined : (device.set(m.id, m), m.id)),
  idbDelete: async (_store: string, id: string) => void device.delete(id),
  idbDeleteIf: async (_store: string, id: string, test: (m: unknown) => boolean) => void (device.has(id) && test(device.get(id)) && device.delete(id)),
}));

const mark = (id: string, done: boolean, at = '2026-12-27T15:00:00Z') =>
  composeMark({ key: `coursework:${id}`, title: `Essay ${id}`, target: { kind: 'coursework', courseworkId: id }, done }, new Date(at));
const saves = () => {
  const sent: [string, boolean][] = [];
  return { sent, send: async (m: WaitingMark): Promise<Sent> => (sent.push([m.key, m.done]), 'saved') };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('document', { querySelector: () => null });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia }));
  device.clear();
  Object.assign(broken, { reads: false, writes: false });
  stopMarks();
  await startMarks('user-a');
});

describe('marks waiting on the device', () => {
  it('show at once, and are still there after the app is closed', async () => {
    await waitToSave(mark('1', true));
    expect(waitingMarks().get('coursework:1')).toEqual({ done: true, isWaiting: true });
    stopMarks();
    expect(waitingMarks().size).toBe(0);
    await startMarks('user-a');
    expect(waitingMarks().get('coursework:1')).toEqual({ done: true, isWaiting: true });
  });

  it('are never shown to or sent for another user, and wait for their own', async () => {
    await waitToSave(mark('1', true));
    await startMarks('user-b');
    const { send, sent } = saves();
    await flushMarks(send);
    expect(waitingMarks().size).toBe(0);
    expect(sent).toEqual([]);
    await startMarks('user-a');
    await flushMarks(send);
    expect(sent).toEqual([['coursework:1', true]]);
  });

  it('are cleared from the device on sign-out, leaving another user’s', async () => {
    await waitToSave(mark('1', true));
    await startMarks('user-b');
    await waitToSave(mark('2', true));
    await clearMarks();
    expect([...device.keys()]).toEqual(['user-a:coursework:1']);
  });

  it('save only the last one asked for, whatever order they arrive in', async () => {
    const first = mark('1', true, '2026-12-27T15:00:00Z');
    const last = mark('1', false, '2026-12-27T15:00:01Z');
    await waitToSave(last);
    await waitToSave(first);
    const { send, sent } = saves();
    await flushMarks(send);
    expect(sent).toEqual([['coursework:1', false]]);
    expect(device.size).toBe(0);
  });

  it('a change made while the older one is being sent goes in after it', async () => {
    await waitToSave(mark('1', true));
    const sent: boolean[] = [];
    await flushMarks(async (m) => {
      if (!sent.length) await waitToSave(mark('1', false, '2026-12-27T15:00:05Z'));
      sent.push(m.done);
      return 'saved';
    });
    expect(sent).toEqual([true, false]);
    expect(device.size).toBe(0);
  });

  it('stay when the connection drops again, without trying the rest', async () => {
    await waitToSave(mark('1', true));
    await waitToSave(mark('2', true));
    const send = vi.fn(async (): Promise<Sent> => 'unreachable');
    await flushMarks(send);
    expect(send).toHaveBeenCalledTimes(1);
    expect(marksNotIn()).toBe(2);
    expect(device.size).toBe(2);
  });

  it('a struggling server doesn’t hold up the others, and is tried again 10s later', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await waitToSave(mark('1', true, '2026-12-27T15:00:00Z'));
      await waitToSave(mark('2', true, '2026-12-27T15:00:01Z'));
      const sent: string[] = [];
      let isStruggling = true;
      await flushMarks(async (m) => (m.key === 'coursework:1' && isStruggling ? 'later' : (sent.push(m.key), 'saved')));
      expect(sent).toEqual(['coursework:2']);
      expect([...device.keys()]).toEqual(['user-a:coursework:1']);
      isStruggling = false;
      await vi.advanceTimersByTimeAsync(10_000);
      expect(sent).toEqual(['coursework:2', 'coursework:1']);
      expect(device.size).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('one the server refuses is dropped and named once', async () => {
    await waitToSave(mark('1', true));
    await flushMarks(async () => 'refused');
    expect(waitingMarks().size).toBe(0);
    expect(device.size).toBe(0);
    expect(refusedMarks().map((m) => m.title)).toEqual(['Essay 1']);
    dismissRefused();
    expect(refusedMarks()).toEqual([]);
  });

  it('one another tab already sent isn’t sent again', async () => {
    await waitToSave(mark('1', true));
    device.clear();
    const { send, sent } = saves();
    await flushMarks(send);
    expect(sent).toEqual([]);
    expect(waitingMarks().size).toBe(0);
  });

  it('a saved one stops waiting, and gives way once the screens have caught up', async () => {
    await waitToSave(mark('1', true));
    const seen: unknown[] = [];
    window.addEventListener('penciled:data-changed', () => seen.push(waitingMarks().get('coursework:1')));
    await flushMarks(saves().send);
    await tick();
    expect(seen).toEqual([{ done: true, isWaiting: false }]);
    expect(waitingMarks().size).toBe(0);
  });

  it('still go in when the device can’t keep them', async () => {
    broken.writes = true;
    await waitToSave(mark('1', true));
    const { send, sent } = saves();
    await flushMarks(send);
    expect(sent).toEqual([['coursework:1', true]]);
  });

  it('still go in when the device can’t be read', async () => {
    await waitToSave(mark('1', true));
    broken.reads = true;
    const { send, sent } = saves();
    await flushMarks(send);
    expect(sent).toEqual([['coursework:1', true]]);
  });

  it('the last tap wins even when the clock has moved back', async () => {
    await waitToSave(mark('1', true, '2026-12-27T15:00:00Z'));
    await waitToSave(mark('1', false, '2026-12-27T14:00:00Z'));
    const { send, sent } = saves();
    await flushMarks(send);
    expect(sent).toEqual([['coursework:1', false]]);
    expect(device.size).toBe(0);
  });

  it('several at once tell the screens to reload once', async () => {
    await waitToSave(mark('1', true));
    await waitToSave(mark('2', true));
    const reloaded = vi.fn();
    window.addEventListener('penciled:data-changed', reloaded);
    await flushMarks(saves().send);
    expect(reloaded).toHaveBeenCalledTimes(1);
  });

  it('several refused at once are handed over together', async () => {
    await waitToSave(mark('1', true));
    await waitToSave(mark('2', true));
    const handed: number[] = [];
    const off = onRefused(() => {
      if (refusedMarks().length) handed.push(refusedMarks().length);
      dismissRefused();
    });
    await flushMarks(async () => 'refused');
    off();
    expect(handed).toEqual([2]);
  });

  it('something unreadable on the device is ignored', async () => {
    device.set('x', { id: 'x' });
    stopMarks();
    await startMarks('user-a');
    expect(waitingMarks().size).toBe(0);
  });
});
