import { describe, expect, it } from 'vitest';
import { withinBudget } from './budget.js';

const HOUR = 3_600_000;

describe('withinBudget', () => {
  it('stops one key that sends too much until the hour is over, and leaves the others alone', async () => {
    const send = (key: string, bytes: number, now: number) => withinBudget(key, async () => bytes, (n) => n, now);
    const start = Date.now();
    await send('greedy', 300 * 1024 * 1024, start);
    await expect(send('greedy', 1, start + 1000)).rejects.toMatchObject({ status: 429 });
    expect(await send('someone else', 1, start + 1000)).toBe(1);
    expect(await send('greedy', 1, start + HOUR)).toBe(1);
  });

  it('stops one key that asks too often', async () => {
    const start = Date.now() + 10 * HOUR;
    const ask = () => withinBudget('chatty', async () => 0, () => 0, start);
    for (let i = 0; i < 20_000; i++) await ask();
    await expect(ask()).rejects.toMatchObject({ status: 429 });
  });
});
