import { HttpError } from './http.js';

const WINDOW_MS = 3_600_000;
const MAX_REQUESTS = 20_000;
const MAX_BYTES = 200 * 1024 * 1024;

const used = new Map<string, { requests: number; bytes: number }>();
let endsAt = 0;

export async function withinBudget<T>(key: string, work: () => Promise<T>, sizeOf: (result: T) => number, now = Date.now()): Promise<T> {
  if (now >= endsAt) {
    used.clear();
    endsAt = now + WINDOW_MS;
  }
  const spent = used.get(key) ?? { requests: 0, bytes: 0 };
  used.set(key, spent);
  if (++spent.requests > MAX_REQUESTS || spent.bytes > MAX_BYTES) throw new HttpError(429, 'That’s a lot for one hour. Try again later.');
  const result = await work();
  spent.bytes += sizeOf(result);
  return result;
}
