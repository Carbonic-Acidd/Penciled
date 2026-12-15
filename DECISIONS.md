# Decisions

Choices made while building autonomously (rule 1). Newest at the bottom of each section.

## Setup
- **Supabase config is `supabase/config.jsonc`** (current CLI default, not `config.toml`). Realtime, edge runtime and analytics are turned off locally since nothing uses them; this makes `supabase start` lighter. Studio and Mailpit stay on.
- **Did not switch to the CLI's "experimental local stack"** that `supabase init` advertises; it's opt-in and the stable stack works.
- **`npm audit` shows 4 moderate warnings** in workbox-build's minimatch (pulled in by vite-plugin-pwa 2). Build-time only, not shipped to users; the only "fix" downgrades vite-plugin-pwa a major version, so left as is.
- **PWA uses vite-plugin-pwa `generateSW`** (precaches the app shell) plus `public/push-sw.js` imported into the worker for push + notification clicks. No custom TypeScript service worker.
- **Server-side relative imports in `api/`, `server/`, `shared/` are extensionless** (moduleResolution `bundler`). Vite, Vitest and Vercel's function bundler all resolve them; see NEEDS_ETHAN if a deploy ever complains.

## Data model
- **Recurring patterns store local wall-clock `time` + weekdays**, not UTC instants, and are expanded in the user's timezone. Storing UTC for a weekly 2pm class would shift it by an hour at every DST change. One-off instants (event starts, due dates) are `timestamptz` (UTC) as CLAUDE.md requires; date-only fields (semester/class ranges, `repeat_until`, completion dates) are `date`.
- **Composite foreign keys `(parent_id, user_id)`** on every child table, so a row can never point at another user's row even by guessing a UUID (RLS alone doesn't check FK targets).
- **Multi-day events are one-off events with a duration over 24h**; no separate "span" repeat type.
- **Weekly event occurrences** fall on the chosen weekdays on or after the event's first date (`starts_at`), at the same local time.
- **DST edge cases:** a wall time skipped by spring-forward (02:30) resolves to the later side (03:30); a repeated fall-back time resolves to its first occurrence.
- **Seed data is relative to "now"** so the calendar always has current content after `npm run db:reset`.
