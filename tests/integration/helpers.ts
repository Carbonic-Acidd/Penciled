import { randomUUID } from 'node:crypto';
import { afterAll } from 'vitest';
import { POST as authPost } from '../../api/auth';
import { POST as dataPost } from '../../api/data';
import type { Db } from '../../server/db';
import { USER_HEADER } from '../../shared/auth';
import { createDb, DbError } from '../../shared/db';
import { isLocal, owner, ownerDb } from '../owner-db';

export { owner, ownerDb };

export const DEV_USER_ID = randomUUID();
export const OTHER_USER_ID = randomUUID();

const seededUsers = [
  { email: 'dev@penciled.local', seedId: '11111111-1111-1111-1111-111111111111', id: DEV_USER_ID },
  { email: 'other@penciled.local', seedId: '22222222-2222-2222-2222-222222222222', id: OTHER_USER_ID },
];

const copyPrefix = randomUUID().slice(1, 8);
const copyId = (seedId: string) => `${seedId[0]}${copyPrefix}${seedId.slice(8)}`;
export const SEMESTER_ID = copyId('a0000000-0000-0000-0000-000000000001');
export const CS_3500_ID = copyId('c0000000-0000-0000-0000-000000000001');
export const MATH_2331_ID = copyId('c0000000-0000-0000-0000-000000000002');

export const databaseUp: boolean = isLocal && await owner.query('select from app.users').then(() => true, () => false);
if (!databaseUp) {
  if (process.env.REQUIRE_DATABASE) throw new Error('The local database is not reachable, and REQUIRE_DATABASE is set.');
  console.warn('The local database is not reachable: integration tests skipped. Run `npm run db:start` and `npm run db:reset`.');
}

const COPIED = ['semesters', 'classes', 'class_patterns', 'coursework', 'events', 'saved_colors'];
const copyEmail = (email: string) => email.replace(/^(dev|other)@/, `${copyPrefix}-$1@`);
export const DEV_EMAIL = copyEmail('dev@penciled.local');
export const OTHER_EMAIL = copyEmail('other@penciled.local');

async function copySeededUser({ email, seedId, id }: (typeof seededUsers)[number]) {
  await owner.query('insert into app.users (id, email, password_hash) select $1, $2, password_hash from app.users where id = $3', [id, copyEmail(email), seedId]);
  await owner.query('update profiles set scratch_pad = original.scratch_pad from profiles original where original.user_id = $1 and profiles.user_id = $2', [seedId, id]);
  for (const table of COPIED) {
    await owner.query(`insert into ${table} select copied.* from ${table} original, jsonb_populate_record(null::${table},
      regexp_replace(to_jsonb(original)::text, '"([0-9a-f])[0-9a-f]{7}(-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"', $1, 'g')::jsonb || jsonb_build_object('user_id', $2::uuid)) copied
      where original.user_id = $3`, [`"\\1${copyPrefix}\\2"`, id, seedId]);
  }
}

if (databaseUp) {
  await Promise.all(seededUsers.map(copySeededUser));
  afterAll(async () => void await owner.query('delete from app.users where id = any ($1)', [seededUsers.map(({ id }) => id)]));
}

export type Auth = string | Record<string, string>;
export const authHeaders = (auth?: Auth): Record<string, string> => (typeof auth === 'string' ? { Authorization: `Bearer ${auth}` } : auth ?? {});

export async function session(email: string, password = 'password123'): Promise<Record<string, string>> {
  const res = await authPost(new Request('http://localhost/api/auth', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'sign-in', email: copyEmail(email), password }),
  }));
  const { user, error } = await res.json();
  if (!res.ok) throw new Error(error);
  return { Cookie: res.headers.get('set-cookie')!.split(';')[0], [USER_HEADER]: user.id };
}

export const browserDb = (auth?: Auth): Db => createDb(async (query) => {
  const res = await dataPost(new Request('http://localhost/api/data', {
    method: 'POST', headers: { ...authHeaders(auth), 'Content-Type': 'application/json' }, body: JSON.stringify(query),
  }));
  const body = await res.json();
  if (!res.ok) throw new DbError(body.error, body.code ?? String(res.status));
  return body;
});

export const signIn = async (email: string): Promise<Db> => browserDb(await session(email));
