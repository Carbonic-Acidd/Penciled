# Development

How Penciled is run, tested and deployed. What the app is: [README.md](../README.md).

## Run locally

Needs Node 22 and Docker Desktop.

```sh
npm ci
npm run db:start      # local Supabase in Docker
npm run env:local     # writes .env from local Supabase (or copy .env.example and fill it in)
npm run db:reset      # apply migrations + seed data
npm run dev           # http://localhost:5173, sign in as dev@penciled.local / password123
```

Locally, Canvas uses a built-in sample feed (`CANVAS_USE_FIXTURES=true`) until a real feed link is saved.

## Checks

- `npm run check` (`scripts/check.sh`): typecheck, lint, unit and integration tests, and the build. It starts local Supabase (Docker) if it isn't running and writes `.env` if there is none, runs every check, then lists what failed. Run it before every commit.
- `npm run e2e:install` once, then `npm run test:e2e`: the Playwright flows on the built app (`vite preview` on the e2e port + 1, with its `/api` calls going to a dev server) at phone and laptop widths, plus an offline test. Each worker signs in as its own copy of the seeded users.
- `npm run screenshots`: one shot of each main screen into `screenshots/`, to check UI changes.
- Browser tests write to the dev user's data and its copies. Run `npm run db:reset` to get the clean seed back.
- CI (`.github/workflows/ci.yml`) runs `scripts/check.sh` and, split across jobs, the e2e tests on every PR and push to `main`. The job named `check` passes only if all of them did. `scripts/e2e-shard.mjs` splits them evenly by the average seconds in `tests/e2e/seconds.json`; a new file counts as the median one. When the jobs' times drift apart, download their logs and run `node scripts/e2e-shard.mjs record <logs>`. Working rules: [CLAUDE.md](../CLAUDE.md).
- GitHub's runners unpack Docker images slowly: about 35 of the 48 seconds local Supabase takes to start there go on fetching and unpacking them, whichever registry they come from. So `scripts/ci-setup.sh` keeps Docker's files in memory and restores a cached database that was already started, then seeds it, because the seed's dates are relative to today. Without a cache, or if the restore fails, it starts Supabase the normal way.
- The `ubuntu-24.04` runner already has Chromium's system libraries, so CI skips Playwright's `install-deps`, whose apt mirror is sometimes very slow: that step usually took 25 seconds, but 216, 291, 358 and 450 in the four worst of 132 runs. It runs only if a library goes missing.

## Production

- **Vercel** builds every push to `main` on GitHub (Carbonic-Acidd/Penciled). Environment variables are set in Vercel → Settings → Environment Variables; the full list is in `.env.example`. In production:
  - `APP_URL` is the live URL;
  - `CANVAS_USE_FIXTURES` is `false`;
  - `TOKEN_ENCRYPTION_KEY` and `CRON_SECRET` are separate from the local ones;
  - `VITE_SHORTCUT_URL` is the shared shortcut's iCloud link, once it's made ([ios-shortcut.md](ios-shortcut.md#the-shared-shortcut-maintainer-once)). Without it, the in-app setup shows how to build the shortcut by hand.

  Changes to environment variables need a redeploy.
- **Supabase** project `uhvvnmbjmrhyurefjyek`.
  - Migrations apply themselves: a production build runs `scripts/migrate-production.mjs` (`supabase db push`) before `vite build`, so a merged migration reaches the database before the code that needs it. If the push fails, the build fails and the last deploy stays live. It needs `SUPABASE_DB_URL` in Vercel (Production only): Supabase → Connect → **Session pooler** URI with the database password filled in (the direct connection is IPv6 only, and Vercel's build machines can't reach it). Production builds fail until it's set. Keep migrations backward-compatible (add first, drop later): the push runs before the build, so a failed build leaves the old code on the new schema.
  - By hand, if ever needed: `npx supabase db push --remote`. Never add `--include-seed`: that would put the test accounts in production.
  - Site URL is the live URL. Sign-ups are open and "Confirm email" is off.
- **Cron:** `vercel.json` runs `/api/cron/canvas-sync` daily, and Vercel sends `CRON_SECRET` with it. The daily database activity should also keep the free Supabase project from pausing.

## iOS

- WebKit on iOS adds 3px of padding on each side inside every `<textarea>`, and `getComputedStyle` doesn't report it. Anything drawn over a text field, like the scratch pad's link underlines, has to add the same 3px. This comes from WebKit's source and hasn't been measured on a phone.

## To do

- **Turn on push in production:** sending is built (`web-push`); without VAPID keys the server only logs what it would send.
  1. Generate keys with `npx web-push generate-vapid-keys`.
  2. Set `VITE_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:`) in Vercel, then redeploy (the public key is built into the app).
  3. On the iPhone: Add to Home Screen, open it from there, Settings → Turn on notifications.
- **Logo and icons:** `design/Polished Penciled Logo on Cream.png` is the source; `npm run icons` cuts out the pencil and squiggle and writes the in-app logo (`src/components/logo.webp`, `logo-dark.webp`) and the favicon, Apple touch icon and PWA icons in `public/`. The Home Screen icon is light only (cream background) in every phone theme.
- **AI parsing (optional):** set `GEMINI_API_KEY` in Vercel (free key from Google AI Studio). Without it, quick add and syllabus reading use rule-based parsers. Set `GEMINI_LOG=true` to see each prompt and answer in the logs.
