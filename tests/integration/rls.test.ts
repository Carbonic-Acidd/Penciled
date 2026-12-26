import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { asUser } from '../../server/db';
import { moveFile, readFile, removeFiles, savePart } from '../../server/files';
import type { TableName } from '../../shared/database.types';
import { browserDb, DEV_USER_ID, OTHER_USER_ID, databaseUp, ownerDb, signIn } from './helpers';

type Row = Record<string, unknown>;
type Answer<T> = PromiseLike<{ data: T | null; error: { code: string; message: string } | null }>;
type Query<T> = Answer<T> & {
  eq(column: string, value: string): Query<T>;
  in(column: string, values: string[]): Query<T>;
  order(column: string): Query<T>;
  select(columns: string): Query<Row[]>;
  single(): Answer<Row>;
};
type Db = {
  from(table: string): { select(columns: string): Query<Row[]>; insert(row: Row): Query<null>; upsert(row: Row, options: { onConflict: string[] }): Query<null>; update(row: Row): Query<null>; delete(): Query<null> };
};
type Ids = Partial<Record<TableName, string>>;

const tables = [
  'semesters', 'classes', 'class_patterns', 'coursework', 'events', 'occurrence_completions',
  'saved_colors', 'canvas_courses', 'review_items', 'push_subscriptions', 'quick_add_requests',
  'quick_add_batches', 'scratch_tabs',
] as const satisfies TableName[];
type Owned = (typeof tables)[number];

const rowsFor = (p: Ids): Record<Owned, Record<string, unknown>> => ({
  semesters: { name: 'RLS semester', start_date: '2026-01-01', end_date: '2026-05-01' },
  classes: { name: 'RLS class', semester_id: p.semesters, start_date: '2026-01-01', end_date: '2026-05-01' },
  class_patterns: { class_id: p.classes, weekdays: [1], start_time: '09:00', end_time: '10:00' },
  coursework: { class_id: p.classes, kind: 'assignment', title: 'RLS hw', due_at: '2026-02-01T15:00:00Z' },
  events: { title: 'RLS event', starts_at: '2026-02-01T15:00:00Z' },
  occurrence_completions: { class_id: p.classes, occurrence_date: '2026-01-05', occurrence_time: '09:00' },
  saved_colors: { name: 'RLS color', hex: '#123456' },
  canvas_courses: { canvas_course_id: 999001, name: 'RLS course', class_id: p.classes },
  review_items: { source: 'canvas', kind: 'coursework_new', payload: { title: 'x' } },
  push_subscriptions: { endpoint: 'https://fcm.googleapis.com/fcm/send/rls', p256dh: 'k', auth: 'a' },
  quick_add_requests: { id: randomUUID(), result: { summary: 'RLS' } },
  quick_add_batches: { result: { summary: 'RLS batch' } },
  scratch_tabs: { name: 'RLS tab', body: 'private' },
});

const links: [Owned, string, Owned, Record<string, unknown>][] = [
  ['classes', 'semester_id', 'semesters', {}],
  ['class_patterns', 'class_id', 'classes', {}],
  ['coursework', 'class_id', 'classes', {}],
  ['occurrence_completions', 'class_id', 'classes', { occurrence_date: '2026-01-12' }],
  ['occurrence_completions', 'event_id', 'events', { class_id: null, occurrence_time: null, occurrence_date: '2026-01-13' }],
  ['canvas_courses', 'class_id', 'classes', { canvas_course_id: 999003 }],
  ['review_items', 'class_id', 'classes', {}],
  ['review_items', 'coursework_id', 'coursework', {}],
  ['review_items', 'duplicate_of_coursework_id', 'coursework', {}],
];

// User B must not be able to read or change any of user A's rows, in any table or in storage.
describe.skipIf(!databaseUp)('row-level security: user isolation', () => {
  let a: Db;
  let b: Db;
  const ids: Ids = {};
  const bIds: Ids = {};
  const filePath = `${DEV_USER_ID}/rls-test/syllabus.pdf`;
  const pdf = (text: string) => new TextEncoder().encode(text);

  beforeAll(async () => {
    a = (await signIn('dev@penciled.local')) as unknown as Db;
    b = (await signIn('other@penciled.local')) as unknown as Db;

    for (const [client, own] of [[a, ids], [b, bIds]] as const) {
      for (const table of tables) {
        const { data, error } = await client.from(table).insert(rowsFor(own)[table]).select('id').single();
        if (error) throw new Error(`${table}: ${error.message}`);
        own[table] = String(data!.id);
      }
    }

    await savePart(DEV_USER_ID, { path: filePath, part: 0, parts: 1, bytes: pdf('secret syllabus') });
  });

  afterAll(async () => {
    if (!a) return;
    const service = ownerDb() as unknown as Db;
    for (const own of [ids, bIds]) {
      for (const table of [...tables].reverse()) if (own[table]) await service.from(table).delete().eq('id', own[table]);
    }
    await removeFiles(DEV_USER_ID, [filePath]);
  });

  it.each(tables)('%s: B cannot read, change or delete A’s row', async (table) => {
    const id = ids[table]!;
    const read = await b.from(table).select('*').eq('id', id);
    expect(read.data).toEqual([]);

    const changed = await b.from(table).update({ created_at: '2000-01-01T00:00:00Z' }).eq('id', id).select('id');
    expect(changed.data ?? []).toEqual([]);

    const deleted = await b.from(table).delete().eq('id', id).select('id');
    expect(deleted.data ?? []).toEqual([]);

    const stillThere = await a.from(table).select('id').eq('id', id);
    expect(stillThere.data).toHaveLength(1);
  });

  it('profiles: B sees only its own profile and cannot change or delete A’s', async () => {
    const all = await b.from('profiles').select('user_id');
    expect(all.data?.map((r) => r.user_id)).toEqual([OTHER_USER_ID]);
    const changed = await b.from('profiles').update({ scratch_pad: 'hacked' }).eq('user_id', DEV_USER_ID).select('user_id');
    expect(changed.data ?? []).toEqual([]);
    const deleted = await b.from('profiles').delete().eq('user_id', DEV_USER_ID).select('user_id');
    expect(deleted.data ?? []).toEqual([]);
    const own = await a.from('profiles').select('scratch_pad').eq('user_id', DEV_USER_ID);
    expect(own.data).toHaveLength(1);
    expect(own.data![0].scratch_pad).not.toBe('hacked');
  });

  it.each(tables)('%s: B cannot insert a row owned by A', async (table) => {
    const res = await b.from(table).insert({ ...rowsFor(ids)[table], user_id: DEV_USER_ID, ...(table === 'saved_colors' && { name: 'RLS spoof' }) });
    expect(res.error?.code).toBe('42501');
  });

  it('profiles: B cannot insert a profile for A', async () => {
    const res = await b.from('profiles').insert({ user_id: DEV_USER_ID });
    expect(res.error?.code).toBe('42501');
  });

  it.each(tables)('%s: B cannot move its own row to A', async (table) => {
    const res = await b.from(table).update({ user_id: DEV_USER_ID }).eq('id', bIds[table]!).select('id');
    expect(res.error?.code).toBe('42501');
    const own = await b.from(table).select('user_id').eq('id', bIds[table]!);
    expect(own.data).toEqual([{ user_id: OTHER_USER_ID }]);
  });

  it('profiles: B cannot move its own profile to A', async () => {
    const res = await b.from('profiles').update({ user_id: DEV_USER_ID }).eq('user_id', OTHER_USER_ID).select('user_id');
    expect(res.error?.code).toBe('42501');
    const own = await b.from('profiles').select('user_id');
    expect(own.data).toEqual([{ user_id: OTHER_USER_ID }]);
  });

  it.each(links)('%s.%s: B cannot attach its row to A’s %s (composite foreign key)', async (table, column, parent, extra) => {
    const inserted = await b.from(table).insert({ ...rowsFor(bIds)[table], ...extra, [column]: ids[parent] });
    expect(inserted.error?.code).toBe('23503');

    const moved = await b.from(table).update({ ...extra, [column]: ids[parent] }).eq('id', bIds[table]!).select('id');
    expect(moved.error?.code).toBe('23503');

    const attached = await (ownerDb() as unknown as Db).from(table).select('user_id').eq(column, ids[parent]!);
    expect(attached.data?.every((r) => r.user_id === DEV_USER_ID)).toBe(true);
  });

  it('user_secrets is unreadable from the browser for everyone', async () => {
    for (const client of [a, b]) {
      const res = await client.from('user_secrets').select('*');
      expect(res.data ?? []).toEqual([]);
    }
  });

  it('user_secrets cannot be written from the browser by either user', async () => {
    const service = ownerDb() as unknown as Db;
    const before = await service.from('user_secrets').select('*').in('user_id', [DEV_USER_ID, OTHER_USER_ID]).order('user_id');
    for (const [client, self] of [[a, DEV_USER_ID], [b, OTHER_USER_ID]] as const) {
      for (const owner of [self, self === DEV_USER_ID ? OTHER_USER_ID : DEV_USER_ID]) {
        expect((await client.from('user_secrets').insert({ user_id: owner, quick_add_token_hash: 'rls' })).error?.code).toBe('42501');
        expect((await client.from('user_secrets').upsert({ user_id: owner, ics_token_hash: 'rls' }, { onConflict: ['user_id'] })).error?.code).toBe('42501');
        expect((await client.from('user_secrets').update({ ics_token_hash: 'rls' }).eq('user_id', owner)).error?.code).toBe('42501');
        expect((await client.from('user_secrets').delete().eq('user_id', owner)).error?.code).toBe('42501');
      }
    }
    const after = await service.from('user_secrets').select('*').in('user_id', [DEV_USER_ID, OTHER_USER_ID]).order('user_id');
    expect(after.data).toEqual(before.data);
  });

  it.each([...tables, 'profiles', 'user_secrets'] as TableName[])('%s: a signed-out client reads nothing and cannot insert', async (table) => {
    const anon = browserDb() as unknown as Db;
    const read = await anon.from(table).select('*');
    expect(read.data ?? []).toEqual([]);
    const row = table === 'profiles' || table === 'user_secrets' ? {} : rowsFor(ids)[table as Owned];
    const inserted = await anon.from(table).insert({ ...row, user_id: DEV_USER_ID });
    expect(inserted.error).not.toBeNull();
  });

  it('syllabi: B cannot read, overwrite, move or delete A’s file', async () => {
    expect(await readFile(OTHER_USER_ID, filePath)).toBeNull();
    await expect(savePart(OTHER_USER_ID, { path: filePath, part: 0, parts: 1, bytes: pdf('evil') })).rejects.toMatchObject({ status: 400 });
    await expect(moveFile(OTHER_USER_ID, filePath, `${OTHER_USER_ID}/mine/syllabus.pdf`)).rejects.toMatchObject({ status: 400 });
    await removeFiles(OTHER_USER_ID, [filePath]);
    expect(new TextDecoder().decode((await readFile(DEV_USER_ID, filePath))!)).toBe('secret syllabus');
  });

  it('syllabi: the database itself refuses a file in another user’s folder', async () => {
    const insert = `insert into app.syllabus_parts (user_id, path, part, parts, bytes) values ($1, $2, 0, 1, 'x')`;
    for (const [user, path] of [[DEV_USER_ID, `${DEV_USER_ID}/rls-test/x.pdf`], [OTHER_USER_ID, `${DEV_USER_ID}/rls-test/x.pdf`]]) {
      await expect(asUser(OTHER_USER_ID, (sql) => sql.query(insert, [user, path]))).rejects.toMatchObject({ code: expect.stringMatching(/^(42501|23514)$/) });
    }
  });

  it('push_subscriptions: refuses an endpoint that is not https on a known push service', async () => {
    for (const endpoint of ['https://169.254.169.254/latest', 'http://fcm.googleapis.com/fcm/send/x', 'https://fcm.googleapis.com.evil.example/x']) {
      const { error } = await a.from('push_subscriptions').insert({ endpoint, p256dh: 'k', auth: 'a' });
      expect(error?.code, endpoint).toBe('23514');
    }
    const beta = await a.from('push_subscriptions').insert({ endpoint: 'https://jmt17.google.com/fcm/send/x', p256dh: 'k', auth: 'a' }).select('id').single();
    expect(beta.error).toBeNull();
    await a.from('push_subscriptions').delete().eq('id', String(beta.data!.id));
  });
});
