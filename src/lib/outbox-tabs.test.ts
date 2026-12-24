import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Queued } from './outbox';

const disk = vi.hoisted(() => new Map<string, unknown>());

vi.mock('./idb', () => ({
  idbAll: async () => [...disk.values()],
  idbFind: async (_store: string, id: string) => disk.get(id) ?? null,
  idbPut: async (_store: string, q: Queued) => void disk.set(q.id, q),
  idbDelete: async (_store: string, id: string) => void disk.delete(id),
  idbClear: async () => disk.clear(),
}));

const { cancel, clearOutbox, enqueue, flushOutbox, startOutbox } = await import('./outbox');

const otherTab = (id: string, change: (q: Queued) => Queued | undefined) => {
  const next = change(disk.get(id) as Queued);
  if (next) disk.set(id, next);
  else disk.delete(id);
};

beforeEach(async () => {
  vi.stubGlobal('indexedDB', {});
  await clearOutbox();
  await startOutbox('user-a');
});

describe('outbox across two tabs', () => {
  it('Undo in a tab that hasn’t seen another tab start sending takes it back rather than dropping it', async () => {
    const q = await enqueue('Lunch tomorrow');
    otherTab(q.id, (s) => ({ ...s, sentAt: new Date().toISOString() }));
    expect(await cancel(q.id)).toBe('taking-back');
    expect(disk.get(q.id)).toMatchObject({ takeBack: true, sentAt: expect.any(String) });
  });

  it('an Undo pressed in another tab during the send takes it back instead of announcing it', async () => {
    const q = await enqueue('Lunch tomorrow');
    const onSent = vi.fn();
    const takeBack = vi.fn(async () => 'done' as const);
    await flushOutbox(async () => otherTab(q.id, (s) => ({ ...s, takeBack: true })), onSent, vi.fn(), takeBack);
    expect(onSent).not.toHaveBeenCalled();
    expect(takeBack).toHaveBeenCalledWith(expect.objectContaining({ id: q.id, takeBack: true }));
    expect(disk.has(q.id)).toBe(false);
  });

  it('an add another tab dropped during the send is taken back, and kept to retry if it can’t be yet', async () => {
    const q = await enqueue('Lunch tomorrow');
    const onSent = vi.fn();
    await flushOutbox(async () => otherTab(q.id, () => undefined), onSent, vi.fn(), async () => 'later');
    expect(onSent).not.toHaveBeenCalled();
    expect(disk.get(q.id)).toMatchObject({ takeBack: true, sentAt: expect.any(String) });
  });
});
