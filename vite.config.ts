import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { devApi } from './server/dev/vite-api.ts';

export default defineConfig(({ mode }) => {
  // Server-side code (dev API handlers, tests) reads process.env like it will on Vercel.
  Object.assign(process.env, { ...loadEnv(mode, process.cwd(), ''), ...process.env });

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
          background_color: '#ffffff',
          theme_color: '#ffffff',
          icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
        },
      }),
    ],
    test: {
      include: ['**/*.test.ts'],
      exclude: ['node_modules', 'tests/e2e/**', 'dist'],
      fileParallelism: false,
      passWithNoTests: true,
    },
  };
});
