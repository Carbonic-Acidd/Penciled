import { defineConfig } from '@playwright/test';
import { loadEnv } from 'vite';

// The smoke test talks to local Supabase directly to reset the dev user's Canvas data.
Object.assign(process.env, { ...loadEnv('development', process.cwd(), ''), ...process.env });

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:5173', viewport: { width: 390, height: 844 } },
  webServer: { command: 'npm run dev', url: 'http://localhost:5173/api/health', reuseExistingServer: true },
});
