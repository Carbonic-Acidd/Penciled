import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from '../../api/auth';
import { POST as dataPost } from '../../api/data';
import { USER_HEADER } from '../../shared/auth';
import { databaseUp, DEV_EMAIL, DEV_USER_ID, OTHER_EMAIL, OTHER_USER_ID, owner, session } from './helpers';

const post = (body: unknown, headers: Record<string, string> = {}, url = 'http://localhost/api/auth') =>
  POST(new Request(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }));
const whoIs = async (headers: Record<string, string>) => (await (await GET(new Request('http://localhost/api/auth', { headers }))).json()).user;
const read = (headers: Record<string, string>) => dataPost(new Request('http://localhost/api/data', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
  body: JSON.stringify({ op: 'select', table: 'profiles', filters: [], anyOf: [], returning: 'user_id', order: [], limit: null, countOnly: false }),
}));
const cookieOf = (res: Response) => res.headers.get('set-cookie')!;

describe.skipIf(!databaseUp)('sign-in', () => {
  const email = `${randomUUID()}@penciled.local`;
  const password = 'correct horse';

  beforeEach(() => owner.query('delete from app.attempts'));
  afterAll(async () => {
    await owner.query('delete from app.users where email = $1', [email]);
    await owner.query('delete from app.attempts');
  });

  it('makes an account with its own profile, and keeps neither the password nor the session token', async () => {
    const res = await post({ action: 'sign-up', email: ` ${email.toUpperCase()} `, password });
    const { user } = await res.json();
    expect(user.email).toBe(email);
    const token = cookieOf(res).split(';')[0].split('=')[1];
    const { rows: [saved] } = await owner.query('select u.password_hash, s.token_hash, p.timezone from app.users u join app.sessions s on s.user_id = u.id join profiles p on p.user_id = u.id where u.id = $1', [user.id]);
    expect(saved.password_hash).toMatch(/^\$2b\$10\$/);
    expect(saved.token_hash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(saved.timezone).toBe('America/New_York');
    const again = await post({ action: 'sign-up', email, password: 'something else' });
    expect(again.status).toBe(409);
    expect((await post({ action: 'sign-in', email, password })).status).toBe(200);
  });

  it('refuses a short, too long or missing password and a bad email, in plain words', async () => {
    for (const [body, words] of [
      [{ email, password: 'short' }, 'Use at least 8 characters'],
      [{ email, password: 'é'.repeat(40) }, 'too long'],
      [{ email: 'nope', password }, 'doesn’t look like an email'],
    ] as const) {
      const res = await post({ action: 'sign-up', ...body });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toContain(words);
    }
  });

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await post({ action: 'sign-in', email: DEV_EMAIL, password: 'wrong' });
    const unknown = await post({ action: 'sign-in', email: 'nobody@penciled.local', password: 'wrong' });
    expect([wrong.status, unknown.status]).toEqual([401, 401]);
    expect(await wrong.json()).toEqual(await unknown.json());
    expect(wrong.headers.get('set-cookie')).toBeNull();
  });

  it('stops guessing after ten tries, for that address only', async () => {
    const guess = (address: string, word: string) => post({ action: 'sign-in', email: OTHER_EMAIL, password: word }, { 'x-real-ip': address });
    for (let i = 0; i < 10; i++) expect((await guess('10.0.0.1', 'wrong')).status).toBe(401);
    expect((await guess('10.0.0.1', 'password123')).status).toBe(429);
    expect((await guess('10.0.0.2', 'password123')).status).toBe(200);
  });

  it('an address that is out of tries uses up nobody else’s', async () => {
    const guess = () => post({ action: 'sign-in', email: OTHER_EMAIL, password: 'wrong' }, { 'x-real-ip': '10.0.0.9' });
    await guess();
    const keys = ['address:10.0.0.9', `pair:${OTHER_EMAIL} 10.0.0.9`, `email:${OTHER_EMAIL}`].map((k) => createHash('sha256').update(k).digest('hex'));
    await owner.query('update app.attempts set hits = 1000 where key = $1', [keys[0]]);
    const others = async () => (await owner.query('select hits from app.attempts where key = any ($1) order by key', [keys.slice(1)])).rows;
    const before = await others();
    expect((await guess()).status).toBe(429);
    expect(before).toEqual([{ hits: 1 }, { hits: 1 }]);
    expect(await others()).toEqual(before);
  });

  it('a right password does not use up the tries', async () => {
    for (let i = 0; i < 12; i++) expect((await post({ action: 'sign-in', email: OTHER_EMAIL, password: 'password123' })).status).toBe(200);
  });

  it('sets a cookie scripts cannot read, locked to https where there is https', async () => {
    const body = { action: 'sign-in', email: DEV_EMAIL, password: 'password123' };
    expect(cookieOf(await post(body))).toMatch(/^penciled=[\w-]{43}; Path=\/; Max-Age=15552000; HttpOnly; SameSite=Lax$/);
    const secure = /^__Host-penciled=[\w-]{43}; Path=\/; Max-Age=15552000; HttpOnly; SameSite=Lax; Secure$/;
    expect(cookieOf(await post(body, {}, 'https://penciled.example/api/auth'))).toMatch(secure);
    vi.stubEnv('VERCEL', '1');
    try {
      expect(cookieOf(await post(body))).toMatch(secure);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('refuses a cross-site form post', async () => {
    const res = await POST(new Request('http://localhost/api/auth', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: '{"action":"sign-out"}' }));
    expect(res.status).toBe(415);
  });

  it('data needs both the cookie and the matching user header', async () => {
    const dev = await session('dev@penciled.local');
    expect(await (await read(dev)).json()).toEqual({ rows: [{ user_id: DEV_USER_ID }], count: null });
    expect((await read({ Cookie: dev.Cookie })).status).toBe(401);
    expect((await read({ [USER_HEADER]: DEV_USER_ID })).status).toBe(401);
    expect((await read({ ...dev, [USER_HEADER]: OTHER_USER_ID })).status).toBe(401);
  });

  it('signing out ends this session at once and leaves the user’s other devices in', async () => {
    const phone = await session('dev@penciled.local');
    const laptop = await session('dev@penciled.local');
    const res = await post({ action: 'sign-out' }, phone);
    expect(cookieOf(res)).toContain('Max-Age=0');
    expect(await whoIs(phone)).toBeNull();
    expect((await read(phone)).status).toBe(401);
    expect(await whoIs(laptop)).toEqual({ id: DEV_USER_ID, email: DEV_EMAIL });
  });

  it('signing in as someone else ends the session that was there', async () => {
    const dev = await session('dev@penciled.local');
    await post({ action: 'sign-in', email: OTHER_EMAIL, password: 'password123' }, dev);
    expect(await whoIs(dev)).toBeNull();
  });

  it('an ended session is refused, and a used one gets its 180 days back', async () => {
    const dev = await session('dev@penciled.local');
    const hash = createHash('sha256').update(dev.Cookie.split('=')[1]).digest('hex');
    await owner.query("update app.sessions set expires_at = now() + interval '1 day' where token_hash = $1", [hash]);
    expect((await whoIs(dev))?.id).toBe(DEV_USER_ID);
    const { rows: [{ days }] } = await owner.query('select extract(day from expires_at - now())::int as days from app.sessions where token_hash = $1', [hash]);
    expect(days).toBeGreaterThanOrEqual(179);
    await owner.query("update app.sessions set expires_at = now() - interval '1 second' where token_hash = $1", [hash]);
    expect(await whoIs(dev)).toBeNull();
    expect((await read(dev)).status).toBe(401);
  });
});
