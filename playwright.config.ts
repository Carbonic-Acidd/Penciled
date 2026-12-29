import { defineConfig } from '@playwright/test';
import { loadEnv } from 'vite';

// The tests talk to local Supabase directly to reset the test users' data.
Object.assign(process.env, { ...loadEnv('development', process.cwd(), ''), ...process.env });

// The tests run on the built app: `vite preview` on the next port, with /api proxied to a dev server on 5174 that has
// Gemini switched off (real env vars beat .env), so quick add uses the deterministic rule parser and tests never spend
// the Gemini quota. Each worker signs in as its own copy of the seeded users (tests/e2e/helpers.ts).
// E2E_PORT gives each git worktree its own servers (otherwise a second worktree would reuse the first one's).
const PORT = Number(process.env.E2E_PORT) || 5174;
const PREVIEW_PORT = PORT + 1;
const CI = !!process.env.CI;
const PROOF_DIR = process.env.PROOF_DIR;

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/global-setup.ts',
  timeout: 60_000,
  workers: 2,
  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  ...(PROOF_DIR ? { outputDir: `${PROOF_DIR}/run` } : {}),
  // CI keeps the HTML report (uploaded as an artifact); locally a plain list.
  reporter: CI ? [['list'], ['html', { open: 'never' }], ['github']] : [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PREVIEW_PORT}`,
    timezoneId: 'America/New_York',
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
    // Offline: at phone width only (the iPhone Home Screen case).
    { name: 'offline', use: { viewport: { width: 390, height: 844 }, hasTouch: true }, testMatch: /offline\.spec\.ts$/ },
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
