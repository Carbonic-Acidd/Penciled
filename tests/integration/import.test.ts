import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
// @ts-expect-error plain .mjs script, no type declarations
import { importSupabase } from '../../scripts/import-supabase.mjs';
// @ts-expect-error plain .mjs script, no type declarations
import { migrate } from '../../scripts/migrate.mjs';
import { databaseUp, owner } from './helpers';

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
const FILE = Buffer.alloc(3 * 1024 * 1024 + 5, 'pdf');
const urlOf = (base: string, name: string) => Object.assign(new URL(base), { pathname: `/${name}` }).href;

const SUPABASE = `
  drop table public.schema_migrations;
  create schema auth; create schema storage;
  create table auth.users (id uuid primary key, email text, encrypted_password text, created_at timestamptz, deleted_at timestamptz);
  create table storage.objects (bucket_id text, name text);
  insert into auth.users values ('${A}', 'Old@Example.edu', '$2a$10$hash', '2026-01-02T03:04:05.123456Z', null), ('${B}', 'google@example.edu', null, now(), null),
    ('00000000-0000-4000-8000-00000000000c', 'gone@example.edu', 'x', now(), now());
  insert into app.users (id, email, password_hash) values ('${A}', 'a', ''), ('${B}', 'b', '');
  update profiles set timezone = 'America/Denver', scratch_pad = 'milk', updated_at = '2026-01-01Z' where user_id = '${A}';
  update user_secrets set quick_add_token_hash = 'q', ics_token_hash = 'i', canvas_feed_url_encrypted = 'sealed', updated_at = '2026-01-01Z' where user_id = '${A}';
  insert into semesters (id, user_id, name, start_date, end_date) values ('${A}', '${A}', 'Fall', '2026-09-01', '2026-12-20');
  insert into classes (id, user_id, semester_id, name, start_date, end_date) values ('${A}', '${A}', '${A}', 'CS', '2026-09-01', '2026-12-20');
  insert into class_patterns (user_id, class_id, weekdays, start_time, end_time) values ('${A}', '${A}', '{1,3}', '09:15', '10:20');
  insert into coursework (id, user_id, class_id, kind, title, due_at, canvas_assignment_id) values ('${A}', '${A}', '${A}', 'exam', 'Zoë’s “exam”', '2026-11-02T04:59:00Z', 9007199254740993);
  insert into events (id, user_id, title, starts_at) values ('${A}', '${A}', 'Lunch', '2026-10-01T16:00:00.654321Z');
  insert into occurrence_completions (user_id, class_id, occurrence_date, occurrence_time) values ('${A}', '${A}', '2026-09-02', '09:15');
  insert into saved_colors (user_id, name, hex) values ('${A}', 'Club', '#123456');
  insert into canvas_courses (user_id, canvas_course_id, name, class_id) values ('${A}', 42, 'CS', '${A}');
  insert into review_items (user_id, source, kind, class_id, payload) values ('${A}', 'canvas', 'coursework_new', '${A}', '{"title": "HW", "n": [1, null]}');
  insert into push_subscriptions (user_id, endpoint, p256dh, auth) values ('${A}', 'https://web.push.apple.com/x', 'k', 'a');
  insert into quick_add_requests (user_id, id, result) values ('${A}', '${A}', '{"undo": []}');
  insert into quick_add_batches (user_id, id, result) values ('${A}', '${A}', '{"undo": []}');
  insert into scratch_tabs (user_id, id, name, color, body) values ('${A}', '${A}', 'Groceries', '#f09a92', 'milk');
  insert into storage.objects values ('syllabi', '${A}/${A}/my syllabus.pdf'), ('syllabi', '${A}/drafts/x/old.pdf'), ('other', '${A}/${A}/no.pdf');`;

describe.skipIf(!databaseUp)('importing from Supabase', () => {
  const admin = process.env.MIGRATE_DATABASE_URL ?? '';
  let source: pg.Client;
  let target: pg.Client;
  const env = { SUPABASE_URL: 'http://supabase.test', SUPABASE_SERVICE_ROLE_KEY: 'key', SUPABASE_DB_URL: '', MIGRATE_DATABASE_URL: '' };

  beforeAll(async () => {
    const [from, to] = ['import_test_source', 'import_test_target'];
    const app = process.env.DATABASE_URL!;
    for (const name of [from, to]) {
      await owner.query(`drop database if exists ${name} with (force)`);
      await owner.query(`create database ${name}`);
      await migrate({ admin: urlOf(admin, name), app: urlOf(app, name) });
    }
    env.SUPABASE_DB_URL = urlOf(admin, from);
    env.MIGRATE_DATABASE_URL = urlOf(admin, to);
    source = new pg.Client(env.SUPABASE_DB_URL);
    target = new pg.Client(env.MIGRATE_DATABASE_URL);
    await Promise.all([source.connect(), target.connect()]);
    await source.query(SUPABASE);
  });

  afterEach(() => vi.unstubAllGlobals());

  afterAll(async () => {
    await Promise.all([source?.end(), target?.end()]);
    for (const name of ['import_test_source', 'import_test_target']) await owner.query(`drop database if exists ${name} with (force)`);
  });

  const serveFile = () => vi.stubGlobal('fetch', vi.fn(async () => new Response(FILE)));

  it('leaves the new database empty when a file can’t be copied', async () => {
    vi.stubGlobal('fetch', async () => new Response('', { status: 404 }));
    await expect(importSupabase(env)).rejects.toThrow('syllabus file');
    expect((await target.query('select from app.users')).rowCount).toBe(0);
  });

  it('copies every row of every table exactly, with the sign-ins and the files', async () => {
    serveFile();
    const { counts, noPassword } = await importSupabase(env);
    expect(noPassword).toBe(1);
    expect(counts).toMatchObject({ users: 2, 'syllabus files': 1 });
    const { rows: tables } = await target.query("select table_name as name from information_schema.columns where table_schema = 'public' and column_name = 'user_id'");
    expect(tables).toHaveLength(15);
    for (const { name } of tables) {
      const all = `select to_jsonb(t)::text as row from public.${name} t order by 1`;
      const [before, after] = [(await source.query(all)).rows, (await target.query(all)).rows];
      expect(before.length, name).toBeGreaterThan(0);
      expect(after, name).toEqual(before);
    }
    const { rows: users } = await target.query('select email, password_hash from app.users order by email desc');
    expect(users).toEqual([{ email: 'old@example.edu', password_hash: '$2a$10$hash' }, { email: 'google@example.edu', password_hash: 'none' }]);
    const { rows: parts } = await target.query('select path, bytes from app.syllabus_parts order by part');
    expect(parts.map((p) => p.path)).toEqual(Array(2).fill(`${A}/${A}/my syllabus.pdf`));
    expect(Buffer.concat(parts.map((p) => p.bytes)).equals(FILE)).toBe(true);
  });

  it('never overwrites people already there unless told to, and never once someone has signed in', async () => {
    serveFile();
    await expect(importSupabase(env)).rejects.toThrow('already has 2 users');
    expect((await importSupabase(env, { replace: true })).counts.users).toBe(2);
    await target.query("insert into app.sessions (token_hash, user_id, expires_at) values ('x', $1, now() + interval '1 day')", [A]);
    await expect(importSupabase(env, { replace: true })).rejects.toThrow('has signed in');
  });
});
