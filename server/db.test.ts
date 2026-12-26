import { afterEach, expect, it, vi } from 'vitest';
import { GET } from '../api/auth.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('says the server is busy when the database can’t be reached, so waiting quick adds aren’t blamed for it', async () => {
  vi.stubEnv('DATABASE_URL', 'postgresql://penciled_app:x@127.0.0.1:1/penciled');
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const res = await GET(new Request('http://localhost/api/auth', { headers: { cookie: `penciled=${'a'.repeat(43)}` } }));
  expect(res.status).toBe(503);
  expect(log).toHaveBeenCalled();
});
