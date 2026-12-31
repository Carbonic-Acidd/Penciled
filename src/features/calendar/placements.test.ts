import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearCache, invalidateAll, read, setCacheStorage, watch } from '../../lib/cache';
import { buildItems, type CalendarData } from './build-items';
import { currentPlacements, placeWhileSaving, withPlacements } from './placements';

const row: CalendarData['events'][number] = {
  id: 'e1', user_id: 'u', created_at: '', updated_at: '', title: 'Trip', starts_at: '2026-06-01T15:00:00.000Z', duration_minutes: 60, repeat: 'once', weekdays: [], repeat_until: null,
  timezone: 'UTC', color: null, location: null, notes: null, link: null, is_completed: false, completed_at: null, source: 'manual', is_edited: false,
};
const dataWith = (event: CalendarData['events'][number]): CalendarData => ({ classes: [], events: [event], coursework: [], completions: [] });
const item = buildItems(dataWith(row), '2026-06-01', '2026-06-01', 'UTC')[0];
const at = (time: string) => ({ start: new Date(`2026-06-01T${time}:00.000Z`), edited: true });
const KEY = 'calendar:UTC:a:b';

function deferred() {
  let resolve!: () => void;
  let reject!: (e: Error) => void;
  const promise = new Promise<void>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

let onServer = row;
const reads: ReturnType<typeof deferred>[] = [];
let unwatch = () => {};
const loaded = async () => {
  for (const d of reads.splice(0)) d.resolve();
  await tick();
};
const shown = () => {
  const [event] = withPlacements(read<CalendarData>(KEY).data!, currentPlacements()).events;
  return [event.starts_at.slice(11, 16), event.duration_minutes, event.is_edited];
};

beforeEach(async () => {
  vi.stubGlobal('window', new EventTarget());
  window.addEventListener('penciled:data-changed', invalidateAll);
  setCacheStorage({ all: async () => [], put: async () => {}, remove: async () => {}, clear: async () => {} });
  await clearCache();
  onServer = row;
  unwatch = watch(KEY, async () => {
    const seen = dataWith(onServer);
    const d = deferred();
    reads.push(d);
    await d.promise;
    return seen;
  });
  await loaded();
});
afterEach(async () => {
  await loaded();
  unwatch();
  vi.unstubAllGlobals();
});

describe('placeWhileSaving', () => {
  it('keeps the newest place over a reload that read the row before the last save', async () => {
    const [first, second] = [deferred(), deferred()];
    const one = placeWhileSaving(item, at('15:15'), at('15:00'), () => first.promise);
    const two = placeWhileSaving(item, at('15:30'), at('15:15'), () => second.promise);
    onServer = { ...row, starts_at: '2026-06-01T15:15:00.000Z' };
    first.resolve();
    await one;
    await loaded();
    expect(read<CalendarData>(KEY).data!.events[0].starts_at).toContain('15:15');
    expect(shown()).toEqual(['15:30', 60, true]);

    onServer = { ...row, starts_at: '2026-06-01T15:30:00.000Z' };
    second.resolve();
    await two;
    expect(shown()[0]).toBe('15:30');
    await loaded();
    expect(currentPlacements().size).toBe(0);
    expect(shown()[0]).toBe('15:30');
  });

  it('shows where the move began when its save fails, then whatever the server has', async () => {
    await expect(placeWhileSaving(item, at('15:30'), at('15:15'), () => Promise.reject(new Error('500')))).rejects.toThrow('500');
    expect(shown()[0]).toBe('15:15');
    await loaded();
    expect(shown()).toEqual(['15:00', 60, false]);
  });

  it('an older failure leaves a newer place alone', async () => {
    const older = deferred();
    const one = placeWhileSaving(item, at('15:15'), at('15:00'), () => older.promise);
    const newer = deferred();
    const two = placeWhileSaving(item, at('15:30'), at('15:15'), () => newer.promise);
    older.reject(new Error('500'));
    await expect(one).rejects.toThrow('500');
    await loaded();
    expect(shown()[0]).toBe('15:30');
    newer.resolve();
    await two;
  });

  it('a new length and a new start both stay, whichever came first', async () => {
    const saving = deferred();
    const all = [
      placeWhileSaving(item, { minutes: 90, edited: true }, { minutes: 60, edited: false }, () => saving.promise),
      placeWhileSaving(item, at('16:00'), at('15:00'), () => saving.promise),
    ];
    expect(shown()).toEqual(['16:00', 90, true]);
    all.push(placeWhileSaving(item, { minutes: 30, edited: true }, { minutes: 90, edited: true }, () => saving.promise));
    expect(shown()).toEqual(['16:00', 30, true]);
    saving.resolve();
    await Promise.all(all);
  });
});
