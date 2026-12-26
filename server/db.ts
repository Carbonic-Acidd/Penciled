import pg from 'pg';
import { createDb, DbError, type Answer, type Db, type Query } from '../shared/db.js';
import { HttpError } from './http.js';
import { compile } from './sql.js';

export type { Db };
export type Sql = Pick<pg.ClientBase, 'query'>;

const QUERY_LIMIT_MS = 15_000;
const SAFE_TO_SHOW = /^(21|22|23)|^(42501|42601|42703|42P01|no_row)$/;

let pool: pg.Pool | undefined;

function getPool(): pg.Pool {
  if (pool) return pool;
  if (!process.env.DATABASE_URL) throw new Error('Missing env var DATABASE_URL');
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 10, idleTimeoutMillis: 5000, connectionTimeoutMillis: 10_000, allowExitOnIdle: true });
  pool.on('error', () => {});
  pool.on('connect', (client) => client.on('error', (e) => console.error('[db] connection lost', e.message)));
  return pool;
}

async function begin(): Promise<pg.PoolClient> {
  const client = await getPool().connect();
  try {
    await client.query('begin');
    return client;
  } catch (e) {
    client.release(true);
    throw e;
  }
}

async function transaction<T>(settings: [name: string, value: string][], work: (sql: Sql) => Promise<T>): Promise<T> {
  const client = await begin().catch(begin).catch((e: unknown) => {
    console.error('[db] can’t be reached', e);
    throw new HttpError(503, 'Penciled can’t reach its database right now. Try again in a minute.');
  });
  try {
    const all: [string, string][] = [['timezone', 'UTC'], ...settings];
    await client.query(`select ${all.map((_, i) => `set_config($${2 * i + 1}, $${2 * i + 2}, true)`).join(', ')}`, all.flat());
    const result = await work(client);
    await client.query('commit');
    client.release();
    return result;
  } catch (e) {
    const clean = await client.query('rollback').then(() => true, () => false);
    client.release(!clean);
    throw e;
  }
}

export const asServer = <T>(work: (sql: Sql) => Promise<T>): Promise<T> => transaction([['statement_timeout', String(QUERY_LIMIT_MS)]], work);

export const asUser = <T>(userId: string, work: (sql: Sql) => Promise<T>, limitMs = QUERY_LIMIT_MS): Promise<T> =>
  transaction([['statement_timeout', String(limitMs)], ['app.user_id', userId], ['role', 'penciled_user']], work);

export async function runQuery(sql: Sql, query: Query): Promise<Answer> {
  const statement = compile(query);
  if (!statement) return { rows: [], count: null };
  const { rows } = await sql.query(statement.text, statement.values);
  return { rows: rows[0]?.rows ?? [], count: rows[0]?.count ?? null };
}

export function toDbError(e: unknown): DbError {
  if (e instanceof DbError) return e;
  return new DbError(e instanceof Error ? e.message : String(e), e instanceof Error && 'code' in e ? String(e.code) : '');
}

export const isSafeToShow = (e: DbError) => SAFE_TO_SHOW.test(e.code);

export const userDb = (userId: string): Db =>
  createDb((query) => asUser(userId, (sql) => runQuery(sql, query)).catch((e: unknown) => { throw toDbError(e); }));

export const serverDb = (): Db =>
  createDb((query) => asServer((sql) => runQuery(sql, query)).catch((e: unknown) => { throw toDbError(e); }));
