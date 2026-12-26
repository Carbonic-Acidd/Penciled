import { beforeEach, expect, it, vi } from 'vitest';
import { POST } from '../api/data';
import { asUser } from '../server/db';

vi.mock('../server/auth', () => ({ authenticate: async () => ({ userId: 'u1' }) }));
vi.mock('../server/db', async (actual) => ({ ...(await actual<object>()), asUser: vi.fn() }));

const failWith = async (code: string, message: string) => {
  vi.mocked(asUser).mockRejectedValueOnce(Object.assign(new Error(message), { code }));
  const query = { op: 'select', table: 'events', filters: [], anyOf: [], returning: '*', order: [], limit: null, countOnly: false };
  const res = await POST(new Request('http://localhost/api/data', { method: 'POST', body: JSON.stringify(query) }));
  return { status: res.status, body: await res.json() };
};

beforeEach(() => void vi.spyOn(console, 'error').mockImplementation(() => {}));

it('tells the app which rule a write broke', async () => {
  expect(await failWith('23505', 'duplicate key value')).toEqual({ status: 400, body: { error: 'duplicate key value', code: '23505' } });
  expect((await failWith('42501', 'permission denied')).status).toBe(403);
});

it('keeps what goes wrong with the server itself out of the answer', async () => {
  for (const code of ['28P01', '53000', 'ECONNREFUSED', 'XX000']) {
    expect(await failWith(code, 'password for penciled_app at ep-secret.neon.tech')).toEqual({ status: 500, body: { error: 'Something went wrong', code: '' } });
  }
});
