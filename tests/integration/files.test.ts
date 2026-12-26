import { randomBytes } from 'node:crypto';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { DELETE, GET, PATCH, PUT } from '../../api/syllabus';
import { fileLink, readFile } from '../../server/files';
import { MAX_PART_BYTES, MAX_PARTS } from '../../shared/syllabus';
import { databaseUp, DEV_USER_ID, OTHER_USER_ID, owner, session } from './helpers';

const FOLDER = `${DEV_USER_ID}/files-test`;
const at = (params: Record<string, string>) => `http://localhost/api/syllabus?${new URLSearchParams(params)}`;

describe.skipIf(!databaseUp)('syllabus files', () => {
  let dev: Record<string, string>;
  beforeAll(async () => void (dev = await session('dev@penciled.local')));
  const put = async (path: string, bytes: Uint8Array, part = 0, parts = 1, type = 'application/pdf') =>
    PUT(new Request(at({ path, part: String(part), parts: String(parts) }), { method: 'PUT', headers: { ...dev, 'Content-Type': type }, body: Buffer.from(bytes) }));

  afterEach(() => owner.query('delete from app.syllabus_parts where starts_with(path, $1) or starts_with(path, $2)', [FOLDER, `${DEV_USER_ID}/drafts/`]));

  it('a file sent in parts comes back whole through its link, with no cookie', async () => {
    const file = new Uint8Array(randomBytes(MAX_PART_BYTES + 1000));
    const path = `${FOLDER}/two parts.pdf`;
    expect((await put(path, file.subarray(0, MAX_PART_BYTES), 0, 2)).status).toBe(200);
    expect(await readFile(DEV_USER_ID, path)).toBeNull();
    expect((await put(path, file.subarray(MAX_PART_BYTES), 1, 2)).status).toBe(200);
    const { url } = await (await GET(new Request(at({ path }), { headers: dev }))).json();
    const res = await GET(new Request(`http://localhost${url}`));
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe('inline; filename="two_parts.pdf"');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(Buffer.from(await res.arrayBuffer()).equals(Buffer.from(file))).toBe(true);
  });

  it('a changed, expired or missing signature opens nothing', async () => {
    const path = `${FOLDER}/a.pdf`;
    await put(path, new Uint8Array([1]));
    const link = new URL(fileLink(DEV_USER_ID, path), 'http://localhost');
    const open = async (change: (params: URLSearchParams) => void) => {
      const url = new URL(link);
      change(url.searchParams);
      return (await GET(new Request(url))).status;
    };
    expect(await open(() => {})).toBe(200);
    expect(await open((p) => p.set('path', `${FOLDER}/b.pdf`))).toBe(404);
    expect(await open((p) => p.set('expires', String(Number(p.get('expires')) + 1)))).toBe(404);
    expect(await open((p) => p.set('signature', 'x'))).toBe(404);
    expect(await open((p) => p.delete('signature'))).toBe(401);
    expect((await GET(new Request(new URL(fileLink(DEV_USER_ID, path, Date.now() - 3_700_000), 'http://localhost')))).status).toBe(404);
  });

  it('nobody gets a link to, or changes, a file in someone else’s folder', async () => {
    const path = `${FOLDER}/mine.pdf`;
    await put(path, new Uint8Array([7]));
    const headers = await session('other@penciled.local');
    expect((await GET(new Request(at({ path }), { headers }))).status).toBe(400);
    expect((await PUT(new Request(at({ path, part: '0', parts: '1' }), { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/pdf' }, body: 'x' }))).status).toBe(400);
    expect((await PATCH(new Request(at({ path, to: `${OTHER_USER_ID}/x.pdf` }), { method: 'PATCH', headers }))).status).toBe(400);
    await DELETE(new Request(at({ path }), { method: 'DELETE', headers }));
    expect(await readFile(DEV_USER_ID, path)).toEqual(new Uint8Array([7]));
  });

  it('takes only PDFs, and no more than 10 MB', async () => {
    const path = `${FOLDER}/big.pdf`;
    expect((await put(path, new Uint8Array([1]), 0, 1, 'text/plain')).status).toBe(415);
    expect((await put(path, new Uint8Array(MAX_PART_BYTES + 1))).status).toBe(400);
    const full = new Uint8Array(MAX_PART_BYTES);
    const statuses: number[] = [];
    for (let part = 0; part < MAX_PARTS; part++) statuses.push((await put(path, full, part, MAX_PARTS)).status);
    expect(statuses).toEqual([200, 200, 200, 413]);
  });

  it('moves a draft to its class and replaces the file that was there', async () => {
    const [from, to] = [`${DEV_USER_ID}/drafts/d1/s.pdf`, `${FOLDER}/s.pdf`];
    await put(to, new Uint8Array([1]));
    await put(from, new Uint8Array([2]));
    const move = async () => (await PATCH(new Request(at({ path: from, to }), { method: 'PATCH', headers: dev }))).status;
    expect(await move()).toBe(200);
    expect(await readFile(DEV_USER_ID, to)).toEqual(new Uint8Array([2]));
    expect(await readFile(DEV_USER_ID, from)).toBeNull();
    expect(await move()).toBe(404);
    expect(await readFile(DEV_USER_ID, to)).toEqual(new Uint8Array([2]));
  });

  it('drops drafts and half-sent files once they are a day old, and keeps whole ones', async () => {
    const [draft, half, whole] = [`${DEV_USER_ID}/drafts/old/s.pdf`, `${FOLDER}/half.pdf`, `${FOLDER}/whole.pdf`];
    await put(draft, new Uint8Array([1]));
    await put(half, new Uint8Array([1]), 0, 2);
    await put(whole, new Uint8Array([1]));
    const kept = async () => (await owner.query('select path from app.syllabus_parts where path = any($1)', [[draft, half, whole]])).rows.map((r) => r.path);
    await put(`${DEV_USER_ID}/drafts/new/s.pdf`, new Uint8Array([2]));
    expect(await kept()).toHaveLength(3);
    await owner.query("update app.syllabus_parts set created_at = now() - interval '2 days' where path = any($1)", [[draft, half, whole]]);
    await put(`${DEV_USER_ID}/drafts/new/s.pdf`, new Uint8Array([2]));
    expect(await kept()).toEqual([whole]);
  });

  it('files sent at the same moment can’t go past the 40 MB a user gets', async () => {
    const part = new Uint8Array(MAX_PART_BYTES);
    const sent = await Promise.all(Array.from({ length: 16 }, (_, i) => put(`${FOLDER}/${i}.pdf`, part)));
    expect(sent.filter((r) => r.status === 200)).toHaveLength(13);
  });
});
