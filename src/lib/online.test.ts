import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { isOnline, onBackOnline, trackedFetch } from './online';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('notices the connection is back within seconds, then checks less often the longer it stays away', async () => {
  const fetch = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
  vi.stubGlobal('fetch', fetch);
  const back = vi.fn();
  const off = onBackOnline(back);
  await expect(trackedFetch('/api/data')).rejects.toThrow();
  expect(isOnline()).toBe(false);
  await vi.advanceTimersByTimeAsync(1000);
  expect(fetch).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(300_000);
  const calls = fetch.mock.calls.length;
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetch).toHaveBeenCalledTimes(calls + 2);
  expect(back).not.toHaveBeenCalled();

  fetch.mockResolvedValue(new Response('ok'));
  await vi.advanceTimersByTimeAsync(30_000);
  expect(isOnline()).toBe(true);
  expect(back).toHaveBeenCalledTimes(1);

  fetch.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(trackedFetch('/api/data')).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(1000);
  expect(isOnline()).toBe(true);
  off();
});
