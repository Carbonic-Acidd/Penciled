# Penciled

A minimal student calendar for phone and laptop. It holds classes, coursework (assignments, quizzes, exams, projects) and events in month, week and day views, plus:

- Canvas sync through the Calendar Feed link;
- syllabus reading;
- voice or text quick add;
- a subscription link for Apple and Google Calendar.

Live at **https://penciledd.vercel.app**. It installs to the iPhone Home Screen as a PWA.

Where to find the rest:

- **[PRD.md](PRD.md):** what the app should do.
- **[CLAUDE.md](CLAUDE.md):** the stack, conventions and rules.
- **[DECISIONS.md](DECISIONS.md):** why things work the way they do.
- **[docs/ios-shortcut.md](docs/ios-shortcut.md):** the iPhone action-button shortcut (students set it up in the app: Settings → Quick add from your iPhone → Set up).

## How it works

| Part | Where | What it does |
|---|---|---|
| App | `src/` | Vite + React PWA. Plain saves (classes, events, completions, colors, scratch pad) go straight to Supabase from the browser, where row-level security limits each user to their own rows. |
| API | `api/` (thin) + `server/` (logic) | Vercel Functions for anything needing secrets or outside services: quick add, Canvas sync, syllabus reading, review approvals, the ICS feed, token resets and the daily cron. Locally, a Vite plugin serves the same files at `/api/*`. |
| Database | Supabase | Postgres, login and the private `syllabi` storage bucket. Schema lives in `supabase/migrations/`; local test data in `supabase/seed.sql`. |
| Shared | `shared/` | Time zones, recurrence, completion rules, Zod schemas and generated database types, used by both sides. |

**Canvas:**
1. Each user pastes their Canvas Calendar Feed link (Canvas → Calendar → Calendar Feed). It's stored encrypted, and unlike a Canvas token it never expires.
2. Sync reads the feed's assignments and works out each one's course and type (exam, quiz or assignment, from the name).
3. New or changed items go to the Review list, never straight onto the calendar.

Sync runs on "Sync now", on app open (if the last sync was over 6 hours ago) and once a day from the Vercel cron. The feed doesn't say what you've submitted, so you mark work done in the app.

**Security:**
- Every table has row-level security.
- Child rows can only point at parent rows the same user owns.
- `user_secrets` (the Canvas feed link, token hashes) is readable only by server code.
- Quick-add and calendar-link tokens are stored as hashes and can be reset in Settings.

## Run locally

Needs Docker Desktop and Node.

```sh
npm install
npm run db:start      # local Supabase in Docker
npm run env:local     # writes .env from local Supabase (or copy .env.example and fill it in)
npm run db:reset      # apply migrations + seed data
npm run dev           # http://localhost:5173, sign in as dev@penciled.local / password123
```

Locally, Canvas uses a built-in sample feed (`CANVAS_USE_FIXTURES=true`) until a real feed link is saved.

## Checks

- `npm run check`: typecheck, lint, unit and integration tests. Integration tests skip if local Supabase isn't running. Run it before every commit.
- `npm run e2e:install` once, then `npm run test:e2e`: the Playwright flows at phone and laptop widths, plus an offline test against the built app (`vite preview` on the e2e port + 1).
- `npm run screenshots`: one shot of each main screen into `screenshots/`, to check UI changes.
- Tests write to the dev user's data. Run `npm run db:reset` to get the clean seed back.
- CI (`.github/workflows/ci.yml`) runs all of the above plus the build on every PR and push to `main`. Workflow rules, PR format and `/fix`: [CLAUDE.md](CLAUDE.md).

## Production

- **Vercel** builds every push to `main` on GitHub (Carbonic-Acidd/Penciled). Environment variables are set in Vercel → Settings → Environment Variables; the full list is in `.env.example`. In production:
  - `APP_URL` is the live URL;
  - `CANVAS_USE_FIXTURES` is `false`;
  - `TOKEN_ENCRYPTION_KEY` and `CRON_SECRET` are separate from the local ones;
  - `VITE_SHORTCUT_URL` is the shared shortcut's iCloud link, once it's made ([docs/ios-shortcut.md](docs/ios-shortcut.md#the-shared-shortcut-maintainer-once)). Without it, the in-app setup shows how to build the shortcut by hand.

  Changes to environment variables need a redeploy.
- **Supabase** project `uhvvnmbjmrhyurefjyek`.
  - Migrations apply themselves: a production build runs `scripts/migrate-production.mjs` (`supabase db push`) before `vite build`, so a merged migration reaches the database before the code that needs it. If the push fails, the build fails and the last deploy stays live. It needs `SUPABASE_DB_URL` in Vercel (Production only): Supabase → Connect → **Session pooler** URI with the database password filled in (the direct connection is IPv6 only, and Vercel's build machines can't reach it). Production builds fail until it's set. Keep migrations backward-compatible (add first, drop later): the push runs before the build, so a failed build leaves the old code on the new schema.
  - By hand, if ever needed: `npx supabase db push --remote`. Never add `--include-seed`: that would put the test accounts in production.
  - Site URL is the live URL. Sign-ups are open and "Confirm email" is off.
- **Cron:** `vercel.json` runs `/api/cron/canvas-sync` daily, and Vercel sends `CRON_SECRET` with it. The daily database activity should also keep the free Supabase project from pausing.

## To do

- **Turn on push in production:** sending is built (`web-push`); without VAPID keys the server only logs what it would send.
  1. Generate keys with `npx web-push generate-vapid-keys`.
  2. Set `VITE_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:`) in Vercel, then redeploy (the public key is built into the app).
  3. On the iPhone: Add to Home Screen, open it from there, Settings → Turn on notifications.
- **Logo and icons:** `design/Polished Penciled Logo on Cream.png` is the source; `npm run icons` cuts out the pencil and squiggle and writes the in-app logo (`src/components/logo.png`, `logo-dark.png`) and the favicon, Apple touch icon and PWA icons in `public/`. The Home Screen icon is light only (cream background) in every phone theme.
- **AI parsing (optional):** set `GEMINI_API_KEY` in Vercel (free key from Google AI Studio). Without it, quick add and syllabus reading use rule-based parsers. Set `GEMINI_LOG=true` to see each prompt and answer in the logs.
- **Design:** the UI is deliberately plain, and week and day views are lists rather than hour grids.
