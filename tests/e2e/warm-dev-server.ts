import { readdirSync } from 'node:fs';
import type { FullConfig } from '@playwright/test';

export default async function warmDevServer(config: FullConfig) {
  const base = config.projects[0].use.baseURL;
  const routes = readdirSync('api', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
  await Promise.allSettled([
    fetch(`${base}/dev-sw.js?dev-sw`),
    ...routes.map((f) => fetch(`${base}/api/${f.slice(0, -3).replaceAll('\\', '/')}`, { method: 'HEAD' })),
  ]);
}
