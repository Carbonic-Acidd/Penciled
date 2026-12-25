import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache, invalidateAll, read, setCacheStorage, watch } from '../../lib/cache';
import { doneMarks, markDone, remark } from './done-marks';

function deferred() {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

let unwatch = () => {};
let onServer: string[];
let fetches: ReturnType<typeof deferred>[];

beforeEach(async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('document', { querySelector: () => null });
  vi.stubGlobal('window', Object.assign(new EventTarget(), { matchMedia }));
  window.addEventListener('penciled:data-changed', invalidateAll);
  setCacheStorage({ all: async () => [], put: async () => {}, remove: async () => {}, clear: async () => {} });
  await clearCache();
  onServer = [];
  fetches = [];
  unwatch = watch('calendar:tz:a:b', async () => {
    const seen = [...onServer];
    const d = deferred();
    fetches.push(d);
    await d.promise;
    return seen;
  });
});
afterEach(() => {
  unwatch();
  vi.unstubAllGlobals();
});

const settleFetches = async () => {
  for (const d of fetches.splice(0)) d.resolve();
  await tick();
};

describe('markDone', () => {
  it('shows at once and stays until the refetched data has it, even when another change restarts that refetch', async () => {
    const save = deferred();
    const marking = markDone('coursework:1', true, () => save.promise);
    expect(doneMarks().get('coursework:1')?.done).toBe(true);

    onServer.push('coursework:1');
    save.resolve();
    await marking;
    invalidateAll();
    fetches.shift()!.resolve();
    fetches.shift()!.resolve();
    await tick();
    expect(read('calendar:tz:a:b').data).toBeUndefined();
    expect(doneMarks().get('coursework:1')?.done).toBe(true);

    await settleFetches();
    expect(read('calendar:tz:a:b').data).toEqual(['coursework:1']);
    expect(doneMarks().has('coursework:1')).toBe(false);
  });

  it('stays when the save worked but the refetch after it failed, until one succeeds', async () => {
    await settleFetches();
    await markDone('coursework:1', true, async () => void onServer.push('coursework:1'));
    fetches.shift()!.reject(new Error('503'));
    await tick();
    expect(doneMarks().get('coursework:1')?.done).toBe(true);
    invalidateAll();
    await settleFetches();
    expect(doneMarks().has('coursework:1')).toBe(false);
  });

  it('goes back when saving fails, and says so to the caller', async () => {
    const save = deferred();
    const marking = markDone('coursework:1', true, () => save.promise);
    save.reject(new Error('offline'));
    await expect(marking).rejects.toThrow('offline');
    expect(doneMarks().has('coursework:1')).toBe(false);
  });

  it('saves done then not done in that order, and shows the last one asked for', async () => {
    const first = deferred();
    const saved: boolean[] = [];
    const done = markDone('class:1', true, () => first.promise.then(() => void saved.push(true)));
    const undone = markDone('class:1', false, async () => void saved.push(false));
    expect(doneMarks().get('class:1')?.done).toBe(false);
    await tick();
    expect(saved).toEqual([]);
    first.resolve();
    await Promise.all([done, undone]);
    expect(saved).toEqual([true, false]);
    await tick();
    expect(doneMarks().get('class:1')?.done).toBe(false);
    await settleFetches();
    await settleFetches();
    expect(doneMarks().has('class:1')).toBe(false);
  });

  it('gives way to a later change saved from the sheet while a refetch is still failing, but not to an older one', async () => {
    await settleFetches();
    await markDone('coursework:1', true, async () => {});
    fetches.shift()!.reject(new Error('503'));
    await tick();
    const swiped = doneMarks().get('coursework:1');
    remark('coursework:1', swiped, false);
    expect(doneMarks().get('coursework:1')?.done).toBe(false);
    remark('coursework:1', swiped, true);
    expect(doneMarks().get('coursework:1')?.done).toBe(false);
    remark('coursework:2', undefined, true);
    expect(doneMarks().has('coursework:2')).toBe(false);
    invalidateAll();
    await settleFetches();
    expect(doneMarks().has('coursework:1')).toBe(false);
  });
});
