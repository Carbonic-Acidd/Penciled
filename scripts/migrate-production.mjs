// Runs before `vite build`. On a Vercel production build it applies pending migrations to the hosted database
// first, so deployed code never runs against a schema missing its columns. If the push fails, the build fails
// and the last deploy stays live. Preview, CI and local builds skip it.
import { execFileSync } from 'node:child_process';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

/** The CLI arguments to run for this environment, or null to skip. */
export function migrateArgs(env) {
  if (env.VERCEL_ENV !== 'production') return null;
  if (!env.SUPABASE_DB_URL) {
    throw new Error('SUPABASE_DB_URL is not set in Vercel (Production). Use the Session pooler connection string; see docs/development.md.');
  }
  // Never --include-seed: that would put the test accounts in production.
  return ['supabase', 'db', 'push', `--remote=${env.SUPABASE_DB_URL}`, '--yes'];
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = migrateArgs(process.env);
  if (args) execFileSync('npx', args, { stdio: 'inherit' });
}
