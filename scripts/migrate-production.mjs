import process from 'node:process';
import { pathToFileURL } from 'node:url';
import { connectionUrls, migrate } from './migrate.mjs';

export function productionUrls(env) {
  return env.VERCEL_ENV === 'production' ? connectionUrls(env) : null;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const urls = productionUrls(process.env);
  if (urls) console.log('Migrations applied:', (await migrate(urls)).join(', ') || 'none pending');
}
