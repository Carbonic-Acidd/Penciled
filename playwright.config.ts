import { defineConfig } from '@playwright/test';
import { loadEnv } from 'vite';

// The tests talk to local Supabase directly to reset the dev user's Canvas data.
Object.assign(process.env, { ...loadEnv('development', process.cwd(), ''), ...process.env });

// Its own dev server on 5174 with Gemini switched off (real env vars beat .env), so quick add uses the
// deterministic rule parser and tests never spend the Gemini quota. Tests share the dev user's data: one worker.
// E2E_PORT gives each git worktree its own server (otherwise a second worktree would reuse the first one's).
const PORT = Number(process.env.E2E_PORT) || 5174;
// The offline test needs the built app and its service worker: `vite preview` on the next port, /api proxied to dev.
const PREVIEW_PORT = PORT + 1;
const CI = !!process.env.CI;
const PROOF_DIR = process.env.PROOF_DIR;

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/warm-dev-server.ts',
  timeout: 60_000,
  workers: 1,
  fullyParallel: false,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  ...(PROOF_DIR ? { outputDir: `${PROOF_DIR}/run` } : {}),
  // CI keeps the HTML report (uploaded as an artifact); locally a plain list.
  reporter: CI ? [['list'], ['html', { open: 'never' }], ['github']] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // A screenshot of every failure lands in test-results/ and the HTML report. Proof shots: `npm run screenshots`.
    screenshot: 'only-on-failure',
    trace: 'off',
    video: PROOF_DIR ? 'on' : 'off',
    // Optional: point at a Chromium that's already installed instead of `npm run e2e:install`.
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
  projects: [
    { name: 'mobile', use: { viewport: { width: 390, height: 844 }, hasTouch: true }, testIgnore: /offline\.spec\.ts$/ },
    // The smoke test drives the phone layout (the "+" button); the core flows cover the laptop layout.
    { name: 'desktop', use: { viewport: { width: 1280, height: 820 } }, testIgnore: /smoke\.spec\.ts$|offline\.spec\.ts$/ },
    // Offline: the built app on the preview server, at phone width (the iPhone Home Screen case).
    { name: 'offline', use: { viewport: { width: 390, height: 844 }, hasTouch: true, baseURL: `http://localhost:${PREVIEW_PORT}` }, testMatch: /offline\.spec\.ts$/ },
  ],
  webServer: [
    {
      command: `npm run dev -- --port ${PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${PORT}/api/health`,
      reuseExistingServer: !CI,
      // APP_URL too, so the subscription link the smoke test fetches points at this server.
      env: { GEMINI_API_KEY: '', APP_URL: `http://localhost:${PORT}` },
    },
    {
      command: `npx vite build && npx vite preview --port ${PREVIEW_PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${PREVIEW_PORT}/api/health`,
      reuseExistingServer: !CI,
      env: { PREVIEW_API: `http://localhost:${PORT}` },
    },
  ],
});
