import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';

const DIR = fileURLToPath(new URL('../db/migrations', import.meta.url));
const APP_ROLE = 'penciled_app';

export function connectionUrls(env) {
  const { MIGRATE_DATABASE_URL: admin, DATABASE_URL: app } = env;
  if (!admin) throw new Error('MIGRATE_DATABASE_URL is not set: the direct connection string of the role that owns the database. See docs/development.md.');
  if (!app) throw new Error('DATABASE_URL is not set: the connection string the app runs with. See docs/development.md.');
  const { username, password } = new URL(app);
  if (username !== APP_ROLE) throw new Error(`DATABASE_URL must sign in as ${APP_ROLE}, not ${username || 'nobody'}: the owner is not held back by row-level security.`);
  if (!password) throw new Error('DATABASE_URL has no password.');
  return { admin, app };
}

export function pendingMigrations(files, applied) {
  const names = files.filter((f) => f.endsWith('.sql')).sort();
  const missing = applied.filter((name) => !names.includes(name));
  if (missing.length) throw new Error(`Applied migrations are missing from db/migrations: ${missing.join(', ')}`);
  return names.filter((name) => !applied.includes(name));
}

async function withClient(connectionString, work) {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 20_000 });
  client.on('error', () => {});
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

const canSignIn = (url) => withClient(url, () => true).catch(() => false);

async function prepareRoles(client, app) {
  const { rows } = await client.query("select rolname from pg_roles where rolname in ('penciled_user', $1)", [APP_ROLE]);
  const exists = (name) => rows.some((r) => r.rolname === name);
  const password = client.escapeLiteral(decodeURIComponent(new URL(app).password));
  if (!exists('penciled_user')) await client.query('create role penciled_user nologin');
  if (!exists(APP_ROLE)) await client.query(`create role ${APP_ROLE} login noinherit password ${password}`);
  else if (!(await canSignIn(app))) await client.query(`alter role ${APP_ROLE} login password ${password}`);
  await client.query(`grant penciled_user to ${APP_ROLE}`);
}

async function applyPending(client) {
  await client.query('begin');
  await client.query("select pg_advisory_xact_lock(hashtext('penciled-migrations'))");
  await client.query('create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  await client.query('alter table public.schema_migrations enable row level security');
  const { rows } = await client.query('select name from public.schema_migrations');
  const names = pendingMigrations(readdirSync(DIR), rows.map((r) => r.name));
  for (const name of names) {
    await client.query(readFileSync(path.join(DIR, name), 'utf8'));
    await client.query('insert into public.schema_migrations (name) values ($1)', [name]);
  }
  await client.query('commit');
  return names;
}

async function checkAppRole(client) {
  const { rows: [role] } = await client.query('select rolname, rolsuper, rolbypassrls, rolinherit from pg_roles where rolname = current_user');
  if (role.rolname !== APP_ROLE || role.rolsuper || role.rolbypassrls || role.rolinherit) {
    throw new Error(`${role.rolname} can get around row-level security. Drop it and run this again, so it is created with the right limits.`);
  }
}

export async function migrate({ admin, app }) {
  const applied = await withClient(admin, async (client) => {
    await prepareRoles(client, app);
    return applyPending(client);
  });
  await withClient(app, checkAppRole);
  return applied;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const applied = await migrate(connectionUrls(process.env));
  console.log(applied.length ? `Applied ${applied.join(', ')}.` : 'The database is up to date.');
}
