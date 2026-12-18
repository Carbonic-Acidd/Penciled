// Writes .env for local dev, tests and CI from the running local Supabase (`npm run db:start` first).
// Leaves an existing .env alone unless run with --force. Usage: npm run env:local [-- --force]
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';

if (existsSync('.env') && !process.argv.includes('--force')) {
  console.log('.env already exists; left as is (pass --force to rewrite it).');
  process.exit(0);
}

const status = Object.fromEntries(
  execSync('npx supabase status -o env', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    .split('\n')
    .map((line) => line.match(/^([A-Z0-9_]+)="?(.*?)"?$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
if (!status.ANON_KEY || !status.SERVICE_ROLE_KEY) {
  console.error('Local Supabase is not running. Start it with `npm run db:start`.');
  process.exit(1);
}

const url = status.API_URL ?? 'http://127.0.0.1:54321';
const env = {
  VITE_SUPABASE_URL: url,
  VITE_SUPABASE_ANON_KEY: status.ANON_KEY,
  SUPABASE_URL: url,
  SUPABASE_ANON_KEY: status.ANON_KEY,
  SUPABASE_SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY,
  TOKEN_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  CRON_SECRET: randomBytes(24).toString('hex'),
  APP_URL: 'http://localhost:5173',
  GEMINI_API_KEY: '',
  CANVAS_USE_FIXTURES: 'true',
};
writeFileSync('.env', Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
console.log('Wrote .env from local Supabase.');
