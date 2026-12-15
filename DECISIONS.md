# Decisions

Choices made while building autonomously (rule 1). Newest at the bottom of each section.

## Setup
- **Supabase config is `supabase/config.jsonc`** (current CLI default, not `config.toml`). Realtime, edge runtime and analytics are turned off locally since nothing uses them; this makes `supabase start` lighter. Studio and Mailpit stay on.
- **Did not switch to the CLI's "experimental local stack"** that `supabase init` advertises; it's opt-in and the stable stack works.
- **`npm audit` shows 4 moderate warnings** in workbox-build's minimatch (pulled in by vite-plugin-pwa 2). Build-time only, not shipped to users; the only "fix" downgrades vite-plugin-pwa a major version, so left as is.
- **PWA uses vite-plugin-pwa `generateSW`** (precaches the app shell) plus `public/push-sw.js` imported into the worker for push + notification clicks. No custom TypeScript service worker.
- **Server-side relative imports in `api/`, `server/`, `shared/` are extensionless** (moduleResolution `bundler`). Vite, Vitest and Vercel's function bundler all resolve them; see NEEDS_ETHAN if a deploy ever complains.
