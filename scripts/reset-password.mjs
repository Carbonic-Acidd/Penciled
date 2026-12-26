import { randomBytes } from 'node:crypto';
import process from 'node:process';
import { hashSync } from 'bcryptjs';
import pg from 'pg';

const email = process.argv[2]?.trim().toLowerCase();
if (!email) throw new Error('Usage: npm run user:reset-password -- <email>');
const password = randomBytes(9).toString('base64url');
const client = new pg.Client({ connectionString: process.env.MIGRATE_DATABASE_URL });
await client.connect();
try {
  const { rowCount } = await client.query(
    'with changed as (update app.users set password_hash = $2 where email = $1 returning id), ended as (delete from app.sessions using changed where user_id = changed.id) select from changed',
    [email, hashSync(password, 10)],
  );
  console.log(rowCount ? `New password: ${password}\nEvery device was signed out.` : 'No account has that email.');
} finally {
  await client.end();
}
