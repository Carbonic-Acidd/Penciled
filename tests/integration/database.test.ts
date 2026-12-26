import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { POST } from '../../api/data';
import { asServer, asUser, serverDb } from '../../server/db';
// @ts-expect-error plain .mjs script, no type declarations
import { migrate } from '../../scripts/migrate.mjs';
// @ts-expect-error plain .mjs script, no type declarations
import { renderTypes } from '../../scripts/write-types.mjs';
import { databaseUp, DEV_USER_ID, owner, session } from './helpers';

const select = { op: 'select', table: 'events', filters: [], anyOf: [], returning: '*', order: [], limit: null, countOnly: false };

describe.skipIf(!databaseUp)('the database', () => {
  it('has row-level security on every table', async () => {
    const { rows } = await owner.query(`select c.oid::regclass::text as name from pg_class c where relkind in ('r', 'p') and relnamespace::regnamespace::text in ('public', 'app') and not relrowsecurity`);
    expect(rows).toEqual([]);
  });

  it('every table with a user_id only opens a user’s own rows, and only to them', async () => {
    const { rows } = await owner.query(`select format('%s.%s', schemaname, tablename) as name, roles::text, qual, with_check from pg_policies order by 1`);
    const server = ['app.attempts', 'app.sessions', 'app.users', 'public.user_secrets'];
    for (const p of rows) {
      if (server.includes(p.name)) expect(p.roles, p.name).toBe('{penciled_app}');
      else expect([p.name, p.roles, p.qual, p.with_check]).toEqual([p.name, '{penciled_user}', '(user_id = ( SELECT app.user_id() AS user_id))', '(user_id = ( SELECT app.user_id() AS user_id))']);
    }
    const { rows: owned } = await owner.query(`select format('%s.%s', table_schema, table_name) as name from information_schema.columns where column_name = 'user_id' and table_schema in ('public', 'app') order by 1`);
    expect(owned.map((r) => r.name).filter((n) => !rows.some((p) => p.name === n))).toEqual([]);
  });

  it('refuses the app’s own login any user table until it acts as a user', async () => {
    const { rows } = await owner.query(`select format('%I.%I', schemaname, tablename) as name from pg_policies where roles::text = '{penciled_user}'`);
    expect(rows.length).toBeGreaterThan(10);
    for (const { name } of rows) await expect(asServer((sql) => sql.query(`select * from ${name}`)), name).rejects.toMatchObject({ code: '42501' });
    expect((await serverDb().from('events').select('id')).error?.code).toBe('42501');
  });

  it('refuses a user the sign-in tables', async () => {
    for (const name of ['app.users', 'app.sessions', 'app.attempts', 'public.user_secrets']) {
      await expect(asUser(DEV_USER_ID, (sql) => sql.query(`select * from ${name}`)), name).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('forgets who it acted as when the request ends', async () => {
    await asUser(DEV_USER_ID, (sql) => sql.query('select 1'));
    const { rows: [now] } = await asServer((sql) => sql.query(`select current_user as role, current_setting('app.user_id', true) as id`));
    expect(now.role).toBe('penciled_app');
    expect(now.id ?? '').toBe('');
  });

  it('migrating again changes nothing', async () => {
    expect(await migrate({ admin: process.env.MIGRATE_DATABASE_URL, app: process.env.DATABASE_URL })).toEqual([]);
  });

  it('matches shared/database.types.ts (npm run db:types)', async () => {
    expect(readFileSync('shared/database.types.ts', 'utf8')).toBe(await renderTypes(process.env.MIGRATE_DATABASE_URL));
  });
});

describe.skipIf(!databaseUp)('POST /api/data', () => {
  const send = async (query: unknown) => POST(new Request('http://localhost/api/data', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...(await session('dev@penciled.local')) }, body: JSON.stringify(query),
  }));

  it('only takes the shape of query the app sends', async () => {
    for (const bad of [{ ...select, table: 'events; drop table events' }, { ...select, table: 'app.users' }, { ...select, op: 'truncate' }, { ...select, order: [{ column: 'id"', descending: false }] }]) {
      expect((await send(bad)).status).toBe(400);
    }
  });

  it('refuses a row or a pile of rows too big to keep, in plain words, and keeps what was there', async () => {
    const pad = async () => (await owner.query('select scratch_pad from profiles where user_id = $1', [DEV_USER_ID])).rows[0].scratch_pad;
    const before = await pad();
    const mine = [{ column: 'user_id', op: 'eq', value: DEV_USER_ID }];
    const long = await send({ op: 'update', table: 'profiles', filters: mine, anyOf: [], returning: null, values: { scratch_pad: 'x'.repeat(300_000) } });
    expect(long.status).toBe(400);
    expect((await long.json()).error).toContain('too long to save');
    expect(await pad()).toBe(before);
    const rows = Array.from({ length: 50 }, () => ({ title: 'quota test', notes: 'x'.repeat(200_000), starts_at: '2026-01-01T00:00:00Z' }));
    const many = await send({ op: 'insert', table: 'events', filters: [], anyOf: [], returning: null, rows, conflict: null });
    expect(many.status).toBe(400);
    expect((await many.json()).error).toContain('Delete something old');
  });

  it('a connection lost mid-query fails that request only', async () => {
    await expect(asServer((sql) => sql.query('select pg_terminate_backend(pg_backend_pid()), pg_sleep(1)'))).rejects.toThrow();
    expect((await send({ ...select, returning: 'id' })).status).toBe(200);
  });

  it('refuses tables and columns outside the app, and a change with no filter', async () => {
    expect((await send({ ...select, table: 'schema_migrations' })).status).toBe(403);
    expect((await send({ ...select, table: 'user_secrets' })).status).toBe(403);
    expect((await send({ ...select, returning: 'id, (select 1)' })).status).toBe(400);
    expect((await send({ ...select, returning: 'user_secrets(*)' })).status).toBe(400);
    expect((await send({ op: 'delete', table: 'events', filters: [], anyOf: [], returning: null })).status).toBe(400);
  });
});
