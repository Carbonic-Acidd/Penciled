import { globSync, readFileSync } from 'node:fs';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { devApi } from './server/dev/vite-api.ts';

const testFiles = ['**/*.test.ts'];
const notTests = ['node_modules/**', 'tests/e2e/**', 'dist/**', '.claude/**', '.worktrees/**'];

function testProjects() {
  const mockFree = globSync(testFiles, { exclude: [...notTests, 'tests/integration/**'] })
    .filter((file) => !/\bvi\b/.test(readFileSync(file, 'utf8')))
    .map((file) => file.replaceAll('\\', '/'));
  return [
    { extends: true as const, test: { name: 'mock-free', include: mockFree, isolate: false } },
    { extends: true as const, test: { name: 'isolated', include: testFiles, exclude: [...notTests, ...mockFree] } },
  ];
}

export default defineConfig(({ mode }) => {
  // Server-side code (dev API handlers, tests) reads process.env like it will on Vercel. Real env vars win;
  // .env values are re-read on every config reload. VITE_ vars are left to Vite (it prefers process.env for them).
  const realEnv = ((globalThis as { realEnv?: NodeJS.ProcessEnv }).realEnv ??= { ...process.env });
  const fileEnv = Object.entries(loadEnv(mode, process.cwd(), '')).filter(([k]) => !k.startsWith('VITE_'));
  Object.assign(process.env, Object.fromEntries(fileEnv), realEnv);

  return {
    plugins: [
      react(),
      devApi(),
      VitePWA({
        // A new version waits until src/app/auto-update.ts says it's a good moment to reload.
        registerType: 'prompt',
        // Push + notification-click handlers live in plain JS next to the generated worker.
        // The whole app shell is saved, the font and images too, so it opens offline (the data: src/lib/cache.ts).
        workbox: { importScripts: ['/push-sw.js'], navigateFallbackDenylist: [/^\/api\//], globPatterns: ['**/*.{js,css,html,woff2,png,webp,svg,ico}'], globIgnores: ['pwa-*.png', 'apple-touch-icon.png'] },
        devOptions: { enabled: true },
        includeManifestIcons: false,
        manifest: {
          name: 'Penciled',
          short_name: 'Penciled',
          description: 'Classes, coursework and everything else on one calendar.',
          start_url: '/',
          display: 'standalone',
          background_color: '#FCF8EC',
          theme_color: '#FCF8EC',
          icons: [
            { src: '/pwa-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
      }),
    ],
    // The offline e2e test runs the built app (the dev service worker saves nothing); its /api calls go to the dev server.
    preview: process.env.PREVIEW_API ? { proxy: { '/api': process.env.PREVIEW_API } } : {},
    test: {
      passWithNoTests: true,
      maxWorkers: '50%',
      projects: testProjects(),
      // Tests always use the rule-based parsers, never the real Gemini API.
      env: { GEMINI_API_KEY: '' },
    },
  };
});
