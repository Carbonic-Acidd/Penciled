import pg from 'pg';
import { runQuery, toDbError, type Db } from '../server/db.js';
import { createDb } from '../shared/db.js';

const connectionString = process.env.MIGRATE_DATABASE_URL ?? '';
export const isLocal = /@(127\.0\.0\.1|localhost)[:/]/.test(connectionString);
export const owner = new pg.Pool({ connectionString, max: 10, allowExitOnIdle: true });

export const ownerDb = (): Db => createDb((query) => runQuery(owner, query).catch((e: unknown) => { throw toDbError(e); }));
