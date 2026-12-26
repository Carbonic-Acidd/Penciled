import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { MAX_SYLLABUS_BYTES, SYLLABUS_TOO_BIG } from '../shared/syllabus.js';
import { key } from './crypto.js';
import { asUser } from './db.js';
import { HttpError } from './http.js';

const LINK_SECONDS = 3600;
const USER_QUOTA_BYTES = 40 * 1024 * 1024;
const NOT_YOURS = 'That file isn’t in your folder.';

export type FilePart = { path: string; part: number; parts: number; bytes: Uint8Array };

const checkOwner = (userId: string, ...paths: string[]) => {
  if (!paths.every((p) => p.startsWith(`${userId}/`))) throw new HttpError(400, NOT_YOURS);
};

export async function savePart(userId: string, { path, part, parts, bytes }: FilePart): Promise<void> {
  checkOwner(userId, path);
  await asUser(userId, async (sql) => {
    await sql.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [userId]);
    if (part === 0) {
      await sql.query(
        `delete from app.syllabus_parts p where path = $1 or (created_at < now() - interval '1 day'
           and (starts_with(path, $2) or parts > (select count(*) from app.syllabus_parts s where s.path = p.path)))`,
        [path, `${userId}/drafts/`],
      );
    }
    const { rows: [used] } = await sql.query<{ file: number; others: number }>(
      `select coalesce(sum(octet_length(bytes)) filter (where path = $1 and part <> $2), 0)::int as file,
              coalesce(sum(octet_length(bytes)) filter (where path <> $1), 0)::int as others from app.syllabus_parts`,
      [path, part],
    );
    if (used.file + bytes.length > MAX_SYLLABUS_BYTES) throw new HttpError(413, SYLLABUS_TOO_BIG);
    if (used.others + used.file + bytes.length > USER_QUOTA_BYTES) throw new HttpError(413, 'Your syllabus space is full. Delete an old class’s syllabus, then try again.');
    await sql.query(
      `insert into app.syllabus_parts (path, part, parts, bytes) values ($1, $2, $3, $4)
       on conflict (user_id, path, part) do update set parts = excluded.parts, bytes = excluded.bytes`,
      [path, part, parts, Buffer.from(bytes)],
    );
  });
}

export async function readFile(userId: string, path: string): Promise<Uint8Array | null> {
  const { rows } = await asUser(userId, (sql) => sql.query<{ parts: number; bytes: string }>("select parts, encode(bytes, 'base64') as bytes from app.syllabus_parts where path = $1 order by part", [path]));
  return rows.length && rows.length === rows[0].parts ? new Uint8Array(Buffer.concat(rows.map((r) => Buffer.from(r.bytes, 'base64')))) : null;
}

export async function moveFile(userId: string, from: string, to: string): Promise<void> {
  checkOwner(userId, from, to);
  const { rowCount } = await asUser(userId, async (sql) => {
    if (from !== to) await sql.query('delete from app.syllabus_parts where path = $1 and exists (select from app.syllabus_parts where path = $2)', [to, from]);
    return sql.query('update app.syllabus_parts set path = $2 where path = $1', [from, to]);
  });
  if (!rowCount) throw new HttpError(404, 'Syllabus file not found');
}

export async function removeFiles(userId: string, paths: string[]): Promise<void> {
  await asUser(userId, (sql) => sql.query('delete from app.syllabus_parts where path = any($1)', [paths]));
}

function signature(path: string, expires: number): Buffer {
  const secret = Buffer.from(hkdfSync('sha256', key(), '', 'syllabus-link', 32));
  return createHmac('sha256', secret).update(`${expires}:${path}`).digest();
}

export function fileLink(userId: string, path: string, now = Date.now()): string {
  checkOwner(userId, path);
  const expires = Math.floor(now / 1000) + LINK_SECONDS;
  return `/api/syllabus?${new URLSearchParams({ path, expires: String(expires), signature: signature(path, expires).toString('base64url') })}`;
}

export function ownerOfLink(params: URLSearchParams, now = Date.now()): { userId: string; path: string } | null {
  const path = params.get('path') ?? '';
  const expires = Number(params.get('expires'));
  const given = Buffer.from(params.get('signature') ?? '', 'base64url');
  const expected = signature(path, expires);
  if (!(expires * 1000 > now) || given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  return { userId: path.split('/')[0], path };
}
