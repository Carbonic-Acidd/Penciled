import { describe, expect, it, vi } from 'vitest';
import { aheadKey, aheadRange, coversRange, wholeMonths } from './saved-ahead';
import { allRows } from '../../lib/all-rows';

describe('the calendar saved ahead', () => {
  it('runs from the month before through five months after, in whole weeks', () => {
    expect(aheadRange('2026-12-27')).toEqual({ from: '2026-11-01', to: '2027-06-05' });
    expect(aheadRange('2026-12-01')).toEqual(aheadRange('2026-12-31'));
  });

  it('covers a range inside it, only in its own time zone', () => {
    const key = aheadKey('America/New_York', aheadRange('2026-12-27'));
    expect(coversRange(key, { tz: 'America/New_York', from: '2027-04-25', to: '2027-06-05' })).toBe(true);
    expect(coversRange(key, { tz: 'America/New_York', from: '2027-05-30', to: '2027-07-03' })).toBe(false);
    expect(coversRange(key, { tz: 'America/New_York', from: '2026-10-25', to: '2026-11-28' })).toBe(false);
    expect(coversRange(key, { tz: 'Europe/Paris', from: '2027-01-01', to: '2027-01-01' })).toBe(false);
  });

  it('covers with an opened range too, and with nothing else', () => {
    const wanted = { tz: 'America/New_York', from: '2026-12-13', to: '2026-12-19' };
    expect(coversRange('calendar:America/New_York:2026-11-29:2027-01-02', wanted)).toBe(true);
    expect(coversRange('due-soon:America/New_York', wanted)).toBe(false);
  });

  it('names the whole months it holds, not the spare days around them', () => {
    expect(wholeMonths({ from: '2026-10-25', to: '2027-06-05' })).toEqual({ from: '2026-11-01', to: '2027-05-31' });
    expect(wholeMonths({ from: '2026-11-01', to: '2027-07-31' })).toEqual({ from: '2026-11-01', to: '2027-07-31' });
  });
});

describe('allRows', () => {
  const table = Array.from({ length: 25 }, (_, id) => ({ id }));
  const capped = (cap: number) => vi.fn(async (from: number, to: number) => ({ data: table.slice(from, Math.min(to + 1, from + cap)), error: null, count: table.length }));

  it('keeps asking until it has every row, whatever the server’s cap', async () => {
    const page = capped(10);
    expect(await allRows(page)).toEqual(table);
    expect(page).toHaveBeenCalledTimes(3);
  });

  it('asks once when one answer holds everything', async () => {
    const page = capped(1000);
    expect(await allRows(page)).toEqual(table);
    expect(page).toHaveBeenCalledTimes(1);
  });

  it('fails rather than pass off part of the rows as all of them', async () => {
    await expect(allRows(async () => ({ data: [], error: null, count: 3 }))).rejects.toThrow();
    await expect(allRows(async () => ({ data: table, error: null, count: null }))).rejects.toThrow();
    await expect(allRows(async () => ({ data: null, error: { message: 'boom' }, count: null }))).rejects.toThrow('boom');
  });
});
