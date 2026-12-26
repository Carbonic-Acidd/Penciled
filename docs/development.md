# Development

How Penciled is run, tested and deployed. What the app is: [README.md](../README.md).

## Run locally

Needs Node 22 and Docker Desktop.

```sh
npm ci
npm run db:start      # local Postgres in Docker
npm run env:local     # writes .env for it (or copy .env.example and fill it in)
npm run db:reset      # apply migrations + seed data
npm run dev           # http://localhost:5173, sign in as dev@penciled.local / password123
```

Locally, Canvas uses a built-in sample feed (`CANVAS_USE_FIXTURES=true`) until a real feed link is saved.

## Checks

- `npm run check` (`scripts/check.sh`): typecheck, lint, unit and integration tests, and the build. It runs every check, then lists what failed. Run `npm run db:start` first, or the integration tests are skipped. Run it before every commit.
- `npm run e2e:install` once, then `npm run test:e2e`: the Playwright flows on the built app (`vite preview` on the e2e port + 1, with its `/api` calls going to a dev server) at phone and laptop widths, plus an offline test. Each worker signs in as its own copy of the seeded users.
- `npm run screenshots`: one shot of each main screen into `screenshots/`, to check UI changes.
- Browser tests write to the dev user's data and its copies. Run `npm run db:reset` to get the clean seed back.
- CI (`.github/workflows/ci.yml`) runs `scripts/check.sh` and, split across jobs, the e2e tests on every PR and push to `main`. The job named `check` passes only if all of them did. `scripts/e2e-shard.mjs` splits them evenly by the average seconds in `tests/e2e/seconds.json`; a new file counts as the median one. When the jobs' times drift apart, download their logs and run `node scripts/e2e-shard.mjs record <logs>`. Working rules: [CLAUDE.md](../CLAUDE.md).
- The `ubuntu-24.04` runner already has Chromium's system libraries, so CI skips Playwright's `install-deps`, whose apt mirror is sometimes very slow: that step usually took 25 seconds, but 216, 291, 358 and 450 in the four worst of 132 runs. It runs only if a library goes missing.

## Production

- **Vercel** builds every push to `main` on GitHub (Carbonic-Acidd/Penciled). Environment variables are set in Vercel → Settings → Environment Variables; the full list is in `.env.example`. In production:
  - `APP_URL` is the live URL;
  - `CANVAS_USE_FIXTURES` is `false`;
  - `TOKEN_ENCRYPTION_KEY` and `CRON_SECRET` are separate from the local ones;
  - `VITE_SHORTCUT_URL` is the shared shortcut's iCloud link, once it's made ([ios-shortcut.md](ios-shortcut.md#the-shared-shortcut-maintainer-once)). Without it, the in-app setup shows how to build the shortcut by hand.

  Changes to environment variables need a redeploy.
- **Neon** holds the database, the sign-ins and the syllabus PDFs. The project belongs in the region Vercel's functions run in (AWS us-east-1 unless it was changed), because each request asks the database several times. Two connection strings in Vercel (Production only):
  - `DATABASE_URL` is what the app runs with: the `penciled_app` role on the **pooled** host. That role can't read a user's rows until a request says which user it is for, and row-level security then holds it to that user.
  - `MIGRATE_DATABASE_URL` is what a build applies migrations with: the owner role on the **direct** host. The app never reads it.

  A production build runs `scripts/migrate-production.mjs` before `vite build`. It creates the two app roles if they are missing, gives `penciled_app` the password in `DATABASE_URL`, applies `db/migrations`, and checks that `penciled_app` can't get around row-level security. If any of that fails, the build fails and the last deploy stays live. Keep migrations backward-compatible (add first, drop later): they run before the build, so a failed build leaves the old code on the new schema.
- **Neon's free plan** (from Neon's docs, December 2026): 100 compute hours, 5 GB of outgoing data a month and 1 GB of storage per project. The compute sleeps after 5 minutes without a query and wakes on the next one. **When the compute hours or the data run out, the database stops until the next month.** That is why the app doesn't poll or hold a connection open for live updates. History for restoring goes back 6 hours. The app holds each user to 8 MB a table, 40 MB of PDFs and 200 MB of answers an hour, so one account can't use up everyone's month. That slows someone set on wearing it out but can't stop them: check Neon's usage page, and if it jumps, add a rate limit rule on `/api/` in Vercel's firewall.
- **Never let Neon's Vercel integration set `DATABASE_URL`.** It fills in the owner role, which isn't held by row-level security. A build refuses it.
- **Vercel's free plan** takes at most 12 functions in `api/` (there are 12) and 4.5 MB per request, so a PDF goes up in 3 MB parts.
- **Changing a user's password:** there is no reset email. Put `MIGRATE_DATABASE_URL` in `.env.neon.local` (gitignored) and run `npm run user:reset-password -- <email>`. It prints a new password and signs out their devices.
- **An iPhone Home Screen app opens a new window without the app's cookies**, so a syllabus opens through a link that is signed and works for an hour.
- **Cron:** `vercel.json` runs `/api/cron/canvas-sync` daily, and Vercel sends `CRON_SECRET` with it.

## Moving from Supabase

Once, before the first deploy on Neon. Users keep their ids, passwords, Canvas links, Shortcut keys and calendar links; everyone signs in once more. Leave `TOKEN_ENCRYPTION_KEY` as it is, or every saved Canvas link becomes unreadable.

1. Make `.env.neon.local` (gitignored) with:

   ```sh
   DATABASE_URL=            # penciled_app, pooled host, with a new long random password (letters and numbers)
   MIGRATE_DATABASE_URL=    # the owner, direct host
   SUPABASE_DB_URL=         # Supabase, Connect, Session pooler
   SUPABASE_CA_CERT=        # path of the certificate from Supabase, Database settings, SSL configuration
   SUPABASE_URL=            # https://<ref>.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=
   ```

2. `node --env-file=.env.neon.local scripts/migrate.mjs` makes the tables and roles.
3. At a quiet time, stop the old app from saving, so nothing written during the move is lost without a word. In Supabase's SQL editor:

   ```sql
   create function public.moving() returns trigger language plpgsql as $$ begin raise exception 'Penciled is moving. Try again in a few minutes.'; end $$;
   do $$ declare t regclass; begin
     for t in select oid from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' loop
       execute format('create trigger moving before insert or update or delete on %s for each statement execute function public.moving()', t);
     end loop;
   end $$;
   ```

   To call the move off, `drop function public.moving() cascade;` turns saving back on.
4. `npm run db:import-supabase` copies everything in one go, or nothing if a step fails, and prints the counts. It only reads from Supabase. Run it again with `--replace` (after `--`) for a fresh copy; it refuses once someone has signed in on Neon.
5. Set `DATABASE_URL` and `MIGRATE_DATABASE_URL` in Vercel for Production, then deploy. Without them the build fails and the old site stays up, still unable to save.

`supabase/` and the `supabase` package stay only because `scripts/check.sh` still starts it.

## To do

- **Turn on push in production:** sending is built (`web-push`); without VAPID keys the server only logs what it would send.
  1. Generate keys with `npx web-push generate-vapid-keys`.
  2. Set `VITE_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT` (a `mailto:`) in Vercel, then redeploy (the public key is built into the app).
  3. On the iPhone: Add to Home Screen, open it from there, Settings → Turn on notifications.
- **Logo and icons:** `design/Polished Penciled Logo on Cream.png` is the source; `npm run icons` cuts out the pencil and squiggle and writes the in-app logo (`src/components/logo.webp`, `logo-dark.webp`) and the favicon, Apple touch icon and PWA icons in `public/`. The Home Screen icon is light only (cream background) in every phone theme.
- **AI parsing (optional):** set `GEMINI_API_KEY` in Vercel (free key from Google AI Studio). Without it, quick add and syllabus reading use rule-based parsers. Set `GEMINI_LOG=true` to see each prompt and answer in the logs.
