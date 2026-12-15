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

## UI
- **Week and day views are time-ordered lists per day** (7 columns on laptop, stacked on phone), not an hour grid. Plain and readable now; an hour grid is design work for later.
- **Projects render as due-time markers** like assignments and quizzes (they have a due date, not a time block). Exams render as blocks (default 60 min if no length).
- **Calendar view + date live in the URL** (`/?view=week&date=2026-12-15`), so back/forward and reloads keep your place.
- **Type toggles are saved in `profiles.hidden_types`**, so they follow you between phone and laptop.
- **Completing a class marks every meeting of that class on that date** (per-date completion key); a class rarely meets twice a day.
- **Playwright browsers live in `node_modules`** (`PLAYWRIGHT_BROWSERS_PATH=0`, set by the `e2e:install` / `test:e2e` scripts), so nothing is installed outside the project.
- **Event form uses start date/time + end date/time** (duration is computed). One shape covers short events and multi-day spans; weekly events default to the start date's weekday if no day is ticked.
- **Saving a class inserts its new patterns before deleting the old ones**, so a failed save never leaves a class without its schedule (supabase-js has no client transactions).
- **Editing a quick-added item sets `is_edited`**, which removes its Undo (CLAUDE.md: undo available until edited).
- **Lint rule `react-hooks/set-state-in-effect` is off**: pages load data with fetch-in-`useEffect` since there's no query library, and that rule flags the pattern.
- **Cross-feature imports are blocked by ESLint** (`no-restricted-imports` on `src/features/**`).
