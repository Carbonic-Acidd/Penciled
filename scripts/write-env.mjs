import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';

if (existsSync('.env') && !process.argv.includes('--force')) {
  console.log('.env already exists; left as is (pass --force to rewrite it).');
  process.exit(0);
}

const env = {
  DATABASE_URL: 'postgresql://penciled_app:penciled@127.0.0.1:54329/penciled',
  MIGRATE_DATABASE_URL: 'postgresql://penciled_owner:penciled@127.0.0.1:54329/penciled',
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  CRON_SECRET: randomBytes(24).toString('hex'),
  APP_URL: 'http://localhost:5173',
  GEMINI_API_KEY: '',
  CANVAS_USE_FIXTURES: 'true',
};
writeFileSync('.env', Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
console.log('Wrote .env for the local database.');
