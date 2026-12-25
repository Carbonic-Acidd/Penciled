import { describe, expect, it } from 'vitest';
import type { QuickAddUndo } from './quick-add.js';
import { undoByDay } from './quick-add-undo.js';

describe('undoByDay', () => {
  const added = (id: string, date?: string): QuickAddUndo => ({ undo: 'delete', table: 'events', id, ...(date ? { date } : {}) });

  it('splits a batch into its days, in calendar order', () => {
    const marked: QuickAddUndo = { undo: 'delete-completions', ids: ['c1'], date: '2026-12-28' };
    const moved: QuickAddUndo = { undo: 'set', table: 'events', id: 'e3', values: { starts_at: '2026-12-29T15:00:00Z' }, date: '2026-12-30' };
    expect(undoByDay([added('e1', '2026-12-29'), marked, added('e2', '2026-12-29'), moved])).toEqual([
      { date: '2026-12-28', undo: [marked] },
      { date: '2026-12-29', undo: [added('e1', '2026-12-29'), added('e2', '2026-12-29')] },
      { date: '2026-12-30', undo: [moved] },
    ]);
  });

  it('keeps every change to one item on the day it ended up', () => {
    const marked: QuickAddUndo = { undo: 'set', table: 'events', id: 'e1', values: { is_completed: false }, date: '2026-12-28' };
    const moved: QuickAddUndo = { undo: 'set', table: 'events', id: 'e1', values: { starts_at: '2026-12-28T15:00:00Z' }, date: '2026-12-30' };
    expect(undoByDay([marked, moved])).toEqual([{ date: '2026-12-30', undo: [marked, moved] }]);
  });

  it('keeps an answer saved before days were recorded as one batch', () => {
    expect(undoByDay([added('e1', '2026-12-29'), added('e2')])).toEqual([]);
  });
});
