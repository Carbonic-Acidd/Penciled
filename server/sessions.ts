import { compare, hash } from 'bcryptjs';
import type { SignedInUser } from '../shared/auth.js';
import { hashToken, randomToken } from './crypto.js';
import { asServer, type Sql } from './db.js';
import { HttpError } from './http.js';

const SESSION_DAYS = 180;
const HASH_ROUNDS = 10;
const HASH_OF_NOTHING = '$2b$10$3AebYi8wYhnnk1iJUVHRCOqGMS5jzPZYiGlsDz.Cz9IYWkSpoA9Ci';
const LIMITS = {
  pair: { hits: 10, minutes: 15 },
  email: { hits: 300, minutes: 60 },
  address: { hits: 1000, minutes: 60 },
  signUp: { hits: 100, minutes: 60 },
} as const;
type Limit = keyof typeof LIMITS;

const isSecure = (request: Request) => !!process.env.VERCEL || new URL(request.url).protocol === 'https:';
const cookieName = (request: Request) => (isSecure(request) ? '__Host-penciled' : 'penciled');

function sessionToken(request: Request): string | null {
  const name = cookieName(request);
  for (const pair of (request.headers.get('cookie') ?? '').split(';')) {
    const [key, value] = pair.trim().split('=', 2);
    if (key === name && value) return value;
  }
  return null;
}

function cookie(request: Request, token: string, seconds: number): string {
  return `${cookieName(request)}=${token}; Path=/; Max-Age=${seconds}; HttpOnly; SameSite=Lax${isSecure(request) ? '; Secure' : ''}`;
}

export const sessionCookie = (request: Request, token: string) => cookie(request, token, SESSION_DAYS * 86_400);
export const clearedCookie = (request: Request) => cookie(request, '', 0);

const clientAddress = (request: Request) => request.headers.get('x-real-ip') ?? 'local';

async function countAttempt(sql: Sql, limit: Limit, subject: string): Promise<string> {
  const key = hashToken(`${limit}:${subject}`);
  const { rows: [row] } = await sql.query<{ hits: number }>(
    `insert into app.attempts as a (key, resets_at) values ($1, now() + make_interval(mins => $2))
     on conflict (key) do update set
       hits = case when a.resets_at < now() then 1 else a.hits + 1 end,
       resets_at = case when a.resets_at < now() then excluded.resets_at else a.resets_at end
     returning hits`,
    [key, LIMITS[limit].minutes],
  );
  if (row.hits > LIMITS[limit].hits) throw new TooManyAttempts();
  return key;
}

class TooManyAttempts extends HttpError {
  constructor() {
    super(429, 'Too many tries. Wait a while, then try again.');
  }
}

async function countAttempts(subjects: [Limit, string][]): Promise<string[]> {
  const keys: string[] = [];
  for (const [limit, subject] of subjects) keys.push(await asServer((sql) => countAttempt(sql, limit, subject)));
  return keys;
}

async function startSession(sql: Sql, userId: string): Promise<string> {
  const token = randomToken();
  await sql.query('delete from app.sessions where expires_at < now()');
  await sql.query('delete from app.attempts where resets_at < now()');
  await sql.query('insert into app.sessions (token_hash, user_id, expires_at) values ($1, $2, now() + make_interval(days => $3))', [hashToken(token), userId, SESSION_DAYS]);
  return token;
}

export async function signIn(request: Request, email: string, password: string): Promise<{ user: SignedInUser; token: string }> {
  const address = clientAddress(request);
  const [perAddress, pair, perEmail] = await countAttempts([['address', address], ['pair', `${email} ${address}`], ['email', email]]);
  const found = await asServer((sql) => sql.query<{ id: string; password_hash: string }>('select id, password_hash from app.users where email = $1', [email]));
  const account = found.rows.at(0);
  const usable = !!account && account.password_hash.startsWith('$2');
  const matches = await compare(password, usable ? account.password_hash : HASH_OF_NOTHING);
  if (!usable || !matches) throw new HttpError(401, 'That email and password don’t match an account.');
  const token = await asServer(async (sql) => {
    await sql.query('delete from app.attempts where key = $1', [pair]);
    await sql.query('update app.attempts set hits = hits - 1 where key = any($1) and hits > 0', [[perAddress, perEmail]]);
    return startSession(sql, account.id);
  });
  return { user: { id: account.id, email }, token };
}

export async function signUp(request: Request, email: string, password: string): Promise<{ user: SignedInUser; token: string }> {
  await countAttempts([['signUp', clientAddress(request)]]);
  const passwordHash = await hash(password, HASH_ROUNDS);
  return asServer(async (sql) => {
    const { rows } = await sql.query<{ id: string }>('insert into app.users (email, password_hash) values ($1, $2) on conflict (email) do nothing returning id', [email, passwordHash]);
    const id = rows.at(0)?.id;
    if (!id) throw new HttpError(409, 'That email already has an account. Sign in instead.');
    return { user: { id, email }, token: await startSession(sql, id) };
  });
}

export async function signOut(request: Request): Promise<void> {
  const token = sessionToken(request);
  if (token) await asServer((sql) => sql.query('delete from app.sessions where token_hash = $1', [hashToken(token)]));
}

export async function sessionUser(request: Request): Promise<SignedInUser | null> {
  const token = sessionToken(request);
  if (!token) return null;
  const { rows } = await asServer((sql) => sql.query<SignedInUser>(
    'select u.id, u.email from app.sessions s join app.users u on u.id = s.user_id where s.token_hash = $1 and s.expires_at > now()', [hashToken(token)],
  ));
  return rows.at(0) ?? null;
}

export async function renewSession(request: Request): Promise<{ user: SignedInUser; token: string } | null> {
  const token = sessionToken(request);
  if (!token) return null;
  const { rows } = await asServer((sql) => sql.query<SignedInUser>(
    `update app.sessions s set expires_at = now() + make_interval(days => $2) from app.users u
     where u.id = s.user_id and s.token_hash = $1 and s.expires_at > now() returning u.id, u.email`, [hashToken(token), SESSION_DAYS],
  ));
  const user = rows.at(0);
  return user ? { user, token } : null;
}
