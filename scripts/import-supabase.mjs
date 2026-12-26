import { readFileSync } from 'node:fs';
import process from 'node:process';
import { pathToFileURL } from 'node:url';
import pg from 'pg';

const TABLES = [
  'semesters', 'classes', 'class_patterns', 'coursework', 'events', 'occurrence_completions', 'saved_colors',
  'canvas_courses', 'review_items', 'push_subscriptions', 'quick_add_requests', 'quick_add_batches', 'scratch_tabs', 'profiles', 'user_secrets',
];
const PUSH_HOSTS = '^https://(fcm\\.googleapis\\.com|jmt17\\.google\\.com|([a-z0-9-]+\\.)*(push\\.apple\\.com|push\\.services\\.mozilla\\.com|notify\\.windows\\.com))/';
const PART_BYTES = 3 * 1024 * 1024;
const NO_PASSWORD = 'none';

function sourceConfig({ SUPABASE_DB_URL, SUPABASE_CA_CERT }) {
  const url = new URL(SUPABASE_DB_URL);
  if (['127.0.0.1', 'localhost'].includes(url.hostname)) return { connectionString: SUPABASE_DB_URL };
  if (!SUPABASE_CA_CERT) throw new Error('SUPABASE_CA_CERT is not set: the path of the certificate from Supabase, Database settings, SSL configuration.');
  url.search = '';
  return { connectionString: url.href, ssl: { ca: readFileSync(SUPABASE_CA_CERT, 'utf8') } };
}

async function connected(config, work) {
  const client = new pg.Client({ connectionTimeoutMillis: 20_000, ...config });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

async function columnsOf(client, table) {
  const { rows } = await client.query("select column_name as name from information_schema.columns where table_schema = 'public' and table_name = $1 order by 1", [table]);
  return rows.map((r) => r.name);
}

async function checkSameTables(from, to) {
  const { rows } = await from.query("select table_name as name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'");
  const unknown = rows.map((r) => r.name).filter((name) => !TABLES.includes(name));
  if (unknown.length) throw new Error(`Supabase has tables this import does not know: ${unknown.join(', ')}`);
  for (const table of TABLES) {
    const [old, now] = [await columnsOf(from, table), await columnsOf(to, table)];
    if (old.join() !== now.join()) throw new Error(`${table} has different columns: ${old.join(', ')} in Supabase, ${now.join(', ')} in the new database.`);
  }
}

async function emptyTarget(to, replace) {
  const { rows: [has] } = await to.query('select (select count(*)::int from app.users) as users, (select count(*)::int from app.sessions) as sessions');
  if (has.sessions) throw new Error('Someone has signed in to the new database, so its data may be newer than Supabase’s. Nothing was changed.');
  if (has.users && !replace) throw new Error(`The new database already has ${has.users} users. Run this with --replace to throw them away and import again.`);
  if (has.users) await to.query('truncate app.users cascade');
}

async function copyUsers(from, to) {
  const { rows } = await from.query("select id, lower(btrim(email)) as email, coalesce(nullif(encrypted_password, ''), $1) as password_hash, created_at from auth.users where email is not null and deleted_at is null", [NO_PASSWORD]);
  await to.query('insert into app.users (id, email, password_hash, created_at) select id, email, password_hash, created_at from json_populate_recordset(null::app.users, $1)', [JSON.stringify(rows)]);
  await to.query('delete from public.profiles');
  await to.query('delete from public.user_secrets');
  return rows;
}

async function copyTable(from, to, table) {
  const filter = table === 'push_subscriptions' ? ' and endpoint ~ $1' : '';
  const { rows: [{ rows, count }] } = await from.query(
    `select coalesce(json_agg(t), '[]')::text as rows, count(*)::int as count from public.${table} t where user_id in (select id from auth.users where email is not null and deleted_at is null)${filter}`,
    filter ? [PUSH_HOSTS] : [],
  );
  const { rowCount } = await to.query(`insert into public.${table} select * from json_populate_recordset(null::public.${table}, $1)`, [rows]);
  if (rowCount !== count) throw new Error(`${table}: ${count} rows in Supabase, ${rowCount} imported`);
  return count;
}

async function copyFiles(from, to, users, { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: key }) {
  const { rows } = await from.query("select name from storage.objects where bucket_id = 'syllabi' and split_part(name, '/', 1) = any($1) and split_part(name, '/', 2) <> 'drafts' order by name", [users]);
  let bytes = 0;
  for (const { name } of rows) {
    const res = await fetch(`${SUPABASE_URL.replace(/\/+$/, '')}/storage/v1/object/syllabi/${name.split('/').map(encodeURIComponent).join('/')}`, { headers: { Authorization: `Bearer ${key}`, apikey: key } });
    if (!res.ok) throw new Error(`Supabase would not give a syllabus file (${res.status}).`);
    const file = Buffer.from(await res.arrayBuffer());
    const parts = Math.ceil(file.length / PART_BYTES);
    for (let part = 0; part < parts; part++) {
      await to.query('insert into app.syllabus_parts (user_id, path, part, parts, bytes) values ($1, $2, $3, $4, $5)', [name.split('/')[0], name, part, parts, file.subarray(part * PART_BYTES, (part + 1) * PART_BYTES)]);
    }
    bytes += file.length;
  }
  return { files: rows.length, bytes };
}

export async function importSupabase(env, { replace = false } = {}) {
  for (const name of ['SUPABASE_DB_URL', 'SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY', 'MIGRATE_DATABASE_URL']) if (!env[name]) throw new Error(`${name} is not set. See docs/development.md.`);
  return connected(sourceConfig(env), (from) => connected({ connectionString: env.MIGRATE_DATABASE_URL }, async (to) => {
    await from.query('begin transaction isolation level repeatable read, read only');
    await to.query('begin');
    await checkSameTables(from, to);
    await emptyTarget(to, replace);
    const users = await copyUsers(from, to);
    const counts = { users: users.length };
    for (const table of TABLES) counts[table] = await copyTable(from, to, table);
    const missing = await to.query('select count(*)::int as n from app.users u where not exists (select from profiles p where p.user_id = u.id) or not exists (select from user_secrets s where s.user_id = u.id)');
    if (missing.rows[0].n) throw new Error(`${missing.rows[0].n} users have no profile or no secrets row in Supabase.`);
    const { files, bytes } = await copyFiles(from, to, users.map((u) => u.id), env);
    await to.query('commit');
    return { counts: { ...counts, 'syllabus files': files }, bytes, noPassword: users.filter((u) => u.password_hash === NO_PASSWORD).length };
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { counts, bytes, noPassword } = await importSupabase(process.env, { replace: process.argv.includes('--replace') });
  for (const [name, count] of Object.entries(counts)) console.log(String(count).padStart(7), name);
  console.log(`Imported everything (${(bytes / 1e6).toFixed(1)} MB of syllabus files).`);
  if (noPassword) console.log(`${noPassword} users never had a password, so they can’t sign in until scripts/reset-password.mjs gives them one.`);
}
