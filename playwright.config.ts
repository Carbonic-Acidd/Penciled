import { defineConfig } from '@playwright/test';
import { loadEnv } from 'vite';

// The tests talk to local Supabase directly to reset the dev user's Canvas data.
Object.assign(process.env, { ...loadEnv('development', process.cwd(), ''), ...process.env });

// Its own dev server on 5174 with Gemini switched off (real env vars beat .env), so quick add uses the
// deterministic rule parser and tests never spend the Gemini quota. Tests share the dev user's data: one worker.
const PORT = 5174;

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  use: { baseURL: `http://localhost:${PORT}` },
  projects: [
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, hasTouch: true } },
    // The smoke test drives the phone layout (the "+" button); the core flows cover the laptop layout.
    { name: 'desktop', use: { viewport: { width: 1280, height: 820 } }, testIgnore: /smoke/ },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort --bypass-lock`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: true,
    // APP_URL too, so the subscription link the smoke test fetches points at this server.
    env: { GEMINI_API_KEY: '', APP_URL: `http://localhost:${PORT}` },
  },
});
