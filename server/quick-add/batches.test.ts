import { afterEach, expect, it, vi } from 'vitest';
import { asServer } from '../db.js';
import { sweepAllBatches } from './batches.js';

vi.mock('../db.js', async (actual) => ({ ...(await actual<object>()), asServer: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

it('a failed cleanup is logged, so the nightly Canvas sync still runs', async () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const down = new Error('connect ECONNREFUSED');
  vi.mocked(asServer).mockRejectedValue(down);
  await expect(sweepAllBatches()).resolves.toBeUndefined();
  expect(log).toHaveBeenCalledWith(expect.stringContaining('old batches'), down);
});
