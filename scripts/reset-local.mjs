import { readFileSync } from 'node:fs';
import process from 'node:process';
import pg from 'pg';
import { connectionUrls, migrate } from './migrate.mjs';

const urls = connectionUrls(process.env);
const { hostname } = new URL(urls.admin);
if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname)) throw new Error(`db:reset deletes everything, so it only runs on a local database, not ${hostname}.`);

const client = new pg.Client({ connectionString: urls.admin });
await client.connect();
await client.query('drop schema if exists app cascade; drop schema public cascade; create schema public');
await migrate(urls);
await client.query(readFileSync('db/seed.sql', 'utf8'));
await client.end();
console.log('Local database reset: migrations and seed applied.');
