# StayAhead

A minimal student calendar for phone and laptop. It holds classes, coursework (assignments, quizzes, exams, projects) and events in month, week and day views, plus:

- Canvas sync through the Calendar Feed link;
- syllabus reading;
- voice or text quick add;
- a subscription link for Apple and Google Calendar.

Live at **https://stayahead-two.vercel.app**. It installs to the iPhone Home Screen as a PWA.

Where to find the rest:

- **[PRD.md](PRD.md):** what the app should do.
- **[CLAUDE.md](CLAUDE.md):** the stack, conventions and rules.
- **[DECISIONS.md](DECISIONS.md):** why things work the way they do.
- **[docs/ios-shortcut.md](docs/ios-shortcut.md):** the iPhone action-button shortcut.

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
cp .env.example .env  # fill the keys from `npx supabase status`, plus TOKEN_ENCRYPTION_KEY and CRON_SECRET
npm run db:reset      # apply migrations + seed data
npm run dev           # http://localhost:5173, sign in as dev@stayahead.local / password123
```

Locally, Canvas uses a built-in sample feed (`CANVAS_USE_FIXTURES=true`) until a real feed link is saved.

## Checks

- `npm run check`: typecheck, lint, unit and integration tests. Integration tests skip if local Supabase isn't running. Run it before every commit.
- `npm run e2e:install` once, then `npm run test:e2e`: the Playwright smoke test.
- Tests write to the dev user's data. Run `npm run db:reset` to get the clean seed back.

## Production

- **Vercel** builds every push to `main` on GitHub (Carbonic-Acidd/StayAhead). Environment variables are set in Vercel → Settings → Environment Variables; the full list is in `.env.example`. In production:
  - `APP_URL` is the live URL;
  - `CANVAS_USE_FIXTURES` is `false`;
  - `TOKEN_ENCRYPTION_KEY` and `CRON_SECRET` are separate from the local ones.

  Changes to environment variables need a redeploy.
- **Supabase** project `uhvvnmbjmrhyurefjyek`.
  - After adding a migration, apply it with `npx supabase db push --remote`. Never add `--include-seed`: that would put the test accounts in production.
  - Site URL is the live URL. Sign-ups are open and "Confirm email" is off.
- **Cron:** `vercel.json` runs `/api/cron/canvas-sync` daily, and Vercel sends `CRON_SECRET` with it. The daily database activity should also keep the free Supabase project from pausing.

## To do

- **Real push notifications:** sending is stubbed; the server only logs what it would send. Device subscriptions are already stored. To turn it on:
  1. Generate keys with `npx web-push generate-vapid-keys`.
  2. Set `VITE_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:`) in Vercel.
  3. Add the `web-push` package and swap the log sender in `server/push/sender.ts`.
  4. Test on the iPhone after Add to Home Screen.
- **Name, logo and icons:** the app uses a placeholder "SA" icon. Add a 180×180 PNG (`apple-touch-icon`) and manifest icons to `public/` once there's a logo.
- **AI parsing (optional):** set `GEMINI_API_KEY` in Vercel (free key from Google AI Studio). Without it, quick add and syllabus reading use rule-based parsers. The Gemini path hasn't been tried against the live API yet.
- **Design:** the UI is deliberately plain, and week and day views are lists rather than hour grids.
