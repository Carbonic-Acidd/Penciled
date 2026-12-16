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
        registerType: 'autoUpdate',
        // Push + notification-click handlers live in plain JS next to the generated worker.
        workbox: { importScripts: ['/push-sw.js'], navigateFallbackDenylist: [/^\/api\//] },
        devOptions: { enabled: true },
        manifest: {
          name: 'StayAhead',
          short_name: 'StayAhead',
          start_url: '/',
          display: 'standalone',
          background_color: '#eef1f5',
          theme_color: '#eef1f5',
          icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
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
