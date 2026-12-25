import { readdirSync } from 'node:fs';
import type { FullConfig } from '@playwright/test';
import { copyId, DEV_USER_ID, service } from './helpers';

export default async function globalSetup(config: FullConfig) {
  const lastUser = copyId(DEV_USER_ID, config.workers - 1);
  const { data, error } = await service.from('profiles').select('user_id').eq('user_id', lastUser).maybeSingle();
  if (error) throw new Error(`Can’t read the seeded users from ${process.env.SUPABASE_URL}: ${error.message}. Is local Supabase running (npm run db:start)?`);
  if (!data) throw new Error(`No seeded user for worker ${config.workers} (${lastUser}). Run npm run db:reset, or use fewer workers: supabase/seed.sql makes 8.`);

  const base = config.projects[0].use.baseURL;
  const routes = readdirSync('api', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  await Promise.allSettled(routes.map((f) => fetch(`${base}/api/${f.slice(0, -3).replaceAll('\\', '/')}`, { method: 'HEAD' })));
}
