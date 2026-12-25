import { describe, expect, it } from 'vitest';
import { selectAll } from './supabase.js';

describe('selectAll', () => {
  it('pages past the 1000-row cap', async () => {
    const rows = Array.from({ length: 1005 }, (_, i) => ({ id: i }));
    const asked: [number, number][] = [];
    const all = await selectAll((from, to) => {
      asked.push([from, to]);
      return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
    });
    expect(all).toEqual(rows);
    expect(asked).toEqual([[0, 999], [1000, 1999]]);
  });

  it('throws the first error', async () => {
    const error = new Error('boom');
    await expect(selectAll(() => Promise.resolve({ data: null, error }))).rejects.toBe(error);
  });
});
