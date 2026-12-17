import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { devApi } from './server/dev/vite-api.ts';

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
        workbox: { importScripts: ['/push-sw.js'], navigateFallbackDenylist: [/^\/api\//] },
        devOptions: { enabled: true },
        includeAssets: ['favicon.ico', 'favicon.svg', 'apple-touch-icon.png'],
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
    test: {
      include: ['**/*.test.ts'],
      exclude: ['node_modules', 'tests/e2e/**', 'dist'],
      fileParallelism: false,
      passWithNoTests: true,
      // Tests always use the rule-based parsers, never the real Gemini API.
      env: { GEMINI_API_KEY: '' },
    },
  };
});
