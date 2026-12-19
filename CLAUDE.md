# Penciled

Minimal student calendar PWA (phone + laptop). Classes, coursework (assignments, quizzes, exams, projects) and events in month/week/day views, with Canvas sync, syllabus reading, voice/text quick add, and an ICS subscription feed. Full requirements: `PRD.md` — read it before building a feature. How it runs, local setup and production: `README.md`. Past design choices: `DECISIONS.md`.

Live at https://penciledd.vercel.app (Vercel builds every push to `main`).

## Stack (decided)

- **Hosting, frontend + backend:** Vercel, Hobby (free) plan
- **Frontend:** Vite + React + TypeScript, PWA via vite-plugin-pwa. UI: plain React and one CSS file, no UI library.
- **Backend:** Vercel Functions in root `api/`, one file per endpoint, web-standard handlers (`export GET/POST(request: Request)` returning `Response`). Handlers stay thin; real logic lives in root `server/` so it can be unit tested. Local dev: a dev-only Vite middleware routes `/api/*` to the same handlers (no `vercel dev`, no Vercel login). Daily cron in `vercel.json`.
- **Database, auth, file storage:** Supabase (free plan). Locally the full stack runs with `npx supabase start` (Docker; no account or keys). Production is a hosted Supabase project; production builds apply new migrations there before building (`scripts/migrate-production.mjs`, needs `SUPABASE_DB_URL` in Vercel). By hand: `npx supabase db push --remote` (never `--include-seed`).
- **Data access:** no ORM. supabase-js with types from `supabase gen types typescript --local` into `shared/database.types.ts`. Schema changes only via `supabase migration new <name>`. Row-level security on every table, scoped to `auth.uid()`. Grant table privileges explicitly in migrations, `service_role` included: hosted Supabase doesn't add them automatically. The service-role key is used only in `server/` code for the cron and token-authenticated endpoints, never in the browser.
- **Login:** email/password. Sign-ups are open to anyone, with email confirmation off. Local dev uses the seeded test users (`dev@penciled.local` / `password123`).
- **File storage:** syllabus PDFs in a private Supabase Storage bucket, one folder per user.
- **AI:** Gemini API, free tier — the only AI provider in v1 (quick-add parsing, syllabus extraction). Used only when `GEMINI_API_KEY` is set; otherwise quick add falls back to chrono-node (also the parser used in tests).
- **Libraries:** unpdf (syllabus text), chrono-node (fallback date parsing), Zod (shared schemas). Recurrence and ICS output are hand-written.
- **Tests:** Vitest for logic and integration (against local Supabase), Playwright for e2e flows and screenshots. Must include: user B can't read or change user A's rows; recurrence and ICS output across a daylight-saving change.
- **Package manager:** npm.
- **Notifications:** Web Push from the PWA (iOS requires Home Screen install)
- **Canvas:** per-user Canvas Calendar Feed link (Canvas → Calendar → Calendar Feed; never expires), encrypted at rest. No personal access token (Northeastern tokens expire every 30 days).
- **Scheduled jobs:** one daily Vercel cron (Canvas sync); Hobby crons run at most once per day

## Layout and naming

- **Folders:** `api/`, `server/`, `shared/` (Zod schemas + generated types), `src/app`, `src/features/<feature>` (features never import from each other), `src/components` (generic only), `src/lib`, `supabase/migrations`, `supabase/seed.sql`, `tests/e2e`.
- **Database:** snake_case, plural table names, singular columns, foreign keys `<singular>_id`, `timestamptz` for every stored time (UTC), booleans start with `is_`/`has_`.
- **Code:** kebab-case file names, PascalCase components and types, camelCase functions and variables, hooks start with `use`.
- **Imports:** relative imports in `api/`, `server/` and `shared/` end in `.js` (`'../server/http.js'`), because Vercel runs them with Node's ESM loader. Browser code in `src/` stays extensionless.
- **Env:** only `VITE_`-prefixed vars reach the browser, so secrets never get that prefix. Keep `.env.example` up to date.
- **Before committing:** run `npm run check` (typecheck, lint, unit and integration tests). Tests write to the dev user's data; `npm run db:reset` restores the seed.

## Run it

Needs Node 22 and Docker. Full setup and production notes: `README.md`.

```sh
npm ci
npm run db:start        # local Supabase in Docker (first run pulls images)
npm run env:local       # writes .env from local Supabase (skips if .env exists)
npm run db:reset        # migrations + seed
npm run dev             # http://localhost:5173, dev@penciled.local / password123
```

| What | Command |
|---|---|
| Typecheck + lint + unit + integration | `npm run check` |
| Unit + integration only | `npm test` (integration skips if Supabase isn't running) |
| Build | `npm run build` |
| E2E (Playwright, phone + laptop) | `npm run e2e:install` once, then `npm run test:e2e` (`-- -g "name"` for one) |
| Screenshots of the main screens | `npm run screenshots` → `screenshots/` (`SCREENSHOT_DIR=screenshots/before` to pick the folder) |

CI (`.github/workflows/ci.yml`) runs all of these on every PR and push to main; the job is `check`. Its Playwright report and screenshots are uploaded as artifacts.

## Workflow

- **Never commit to `main`.** Every change goes through a PR; `main` requires the `check` job to pass and the branch to be up to date.
- **Branches:** `fix/short-name`, `feat/short-name` or `chore/short-name` (2–4 kebab-case words).
- **Commits:** Conventional Commits, one short line: `fix(calendar): keep 11:59pm work on its day`, `feat(quick-add): …`, `chore: …`, `test: …`, `docs: …`.
- **Tests with every change:** add or update a test that fails without it. Never skip or weaken a test to get green.
- **UI changes:** attach before/after screenshots as proof (`npm run screenshots` twice, then `scripts/publish-proof.sh <name> <dir>` to embed them; it uploads the images to a secret gist, nothing goes into the repo).
- **`/fix <description>`** (`.claude/skills/fix/`) runs the whole loop: branch, `researcher` agent, fix + tests, checks, screenshots, `reviewer` agent, PR. Agents live in `.claude/agents/`.
- **Behind or conflicting PRs** are rebased onto main by `.github/workflows/pr-sync.yml` (real conflicts get a comment; resolve them by hand). If your branch was rebased, `git pull --rebase` before pushing again. Label a PR `no-auto-rebase` to opt out.

- **No Claude credit, ever.** Claude is never a commit author, co-author or PR signer: no `Co-Authored-By`, `Claude-Session` or "Generated with" lines. `.claude/settings.json` turns attribution off and sets the git author; the `No Claude credit` workflow cleans PR bodies and fails on commits that credit Claude (fix with `scripts/strip-claude.sh && git push --force-with-lease`).

### PR format

Title: the commit line. Body: `.github/pull_request_template.md`, filled in briefly:

- **Goal:** what we set out to do.
- **Fix:** how it was fixed (short bullets).
- **Why:** why this approach.
- **Testing:** how it was tested.
- **Proof:** before/after screenshots or a recording for UI changes; otherwise "No UI change."

Example:

```markdown
fix(calendar): keep 11:59pm work on its day in week view

## Goal
Assignments due at 11:59pm showed on the next day in week view.

## Fix
- `hour-grid.tsx` places due-time items by their due minute, not due minute + block height.
- Blocks that would cross midnight end at 11:59pm instead.

## Why
Coursework never crosses midnight (CLAUDE.md), so clamping the block is the rule, not a workaround.

## Testing
- New e2e step in `core.spec.ts`: an 11:59pm assignment stays on today's column.
- `npm run check`, `npm run build`, `npm run test:e2e` all pass.

## Proof
| Before | After |
|---|---|
| ![before](https://gist.githubusercontent.com/Carbonic-Acidd/<gist-id>/raw/before-desktop-week.png) | ![after](https://gist.githubusercontent.com/Carbonic-Acidd/<gist-id>/raw/after-desktop-week.png) |
```

### Parallel sessions: one worktree per task

Several Claude sessions can work at once if each has its own git worktree and branch:

```sh
git fetch origin main
git worktree add ../penciled-week-overlap -b fix/week-overlap origin/main
cd ../penciled-week-overlap && npm ci && cp ../Penciled/.env .env
```

- One task, one worktree, one branch. Remove it after merge: `git worktree remove ../penciled-week-overlap`.
- All worktrees share one local Supabase and the dev user's data. Give each its own dev and e2e ports (`npm run dev -- --port 5180`, `E2E_PORT=5181 npm run test:e2e`; e2e also uses the next port, 5182, for the built app), and run e2e or integration tests in one worktree at a time.

## Product decisions

- Name: "Penciled" (renamed from StayAhead on 2026-12-16). Logo: the pencil bent into a "p" (`design/Polished Penciled Logo on Cream.png`); `npm run icons` cuts the mark (with its squiggle) out of that PNG for the in-app logo and every icon; the Home Screen icon is light only. The UI is built around it: see `REDESIGN_PLAN.md`.
- Assignments, quizzes and projects (due-time items) have no length: in week/day they are a short block at their due time ("Due 11:59pm"), in month just the name. Classes, exams and events are time blocks. Coursework never crosses midnight. No check rings: mark done from the item sheet (or swipe on phone); done items are gray.
- An exam or quiz of a class that falls in one of its meetings takes that meeting's place: the class isn't shown that day and the exam or quiz fills the meeting's time slot, whatever its length. Quick add, Canvas and syllabus approvals move exams and quizzes on a class day to the meeting; the coursework form offers the class's meetings to pick ("In place of class", also opened from a class's sheet) and snaps a time typed inside class. Delete or move it and the class is back. Days without class (finals) are unchanged.
- Event detail fields: location, notes, link. Project progress is a 0–100 percentage.
- A class can have several weekly meeting patterns, each with its own days, times and optional location.
- Office hours are stored as weekly patterns on the class and shown on the class page only, not on the calendar.
- Canvas wins over syllabus: a syllabus exam on the same class and date is tagged "likely duplicate" in the review list with reject pre-selected.
- The Canvas feed has no submission status, so completion is marked in the app only. New and changed Canvas items go through review. Rejected Canvas items stay hidden unless Canvas changes them again.
- Sync on app open only if the last check was more than 6 hours ago.
- Canvas classification (by name, since the feed has no type): exam/midterm/final → exam; quiz → quiz; anything else → assignment. Only feed assignments are imported, not Canvas calendar events.
- Editing a recurring class or event edits the whole series; completion is the only per-date exception (classes and weekly events). Weekly events have an optional "until" date.
- Quick add: strip only a leading "add", "create" or "schedule" — never "generate" ("Generate" is a club name). Result is an event unless the sentence names a coursework type plus a matching class. Gemini gets the current class list and matches nicknames ("diff eq"); the rule parser matches course codes, name words and word prefixes ("lin alg"). An exam or quiz on a day its class meets takes that meeting's slot (a said time outside class is kept); assignments and projects default to 11:59pm.
- Quick add can mark one existing item done ("diff eq class canceled Monday", "cancel my differnetial equations calss on monday", "finished statics homework"), tolerating typos, shortenings and past dates (see DECISIONS.md "Smarter done sentences"); if nothing plausible matches, nothing is written. Gibberish or an accidental press returns 422 and writes nothing. Toast and push are one short line ("Lunch with Sam at Tatte Fri 3–4pm"); tapping opens the item.
- Learned defaults: from past events with the same normalized name, fill location and duration from the most common value, and time only if every past event used the same time.
- Quick-add endpoint `POST /api/quick-add` with a per-user bearer token. Quick-add and ICS tokens are stored hashed, separate per purpose, and resettable.
- Undo deletes the created item; available from the toast and the item popup until the item is edited.
- Semesters archive only by hand ("Archive", from the semester's … menu or page); there is no automatic archiving after the end date. Every unarchived semester has a tab on Classes, by start date; archived ones appear on the Archived page and still show on the calendar. Every semester opens on its own page to edit, archive, unarchive or delete (delete asks twice: open the box, then type the name; it removes its classes and their coursework).
- Per-user timezone, default America/New_York. Weeks start Sunday.
- ICS: classes and weekly events use RRULE + EXDATE (EXDATE removes completed occurrences).
- PWA manifest and service worker now; push subscriptions stored; push sending is stubbed to the log until VAPID keys are set.
- Screens share one cache (`src/lib/cache.ts`): a screen seen before draws at once and refreshes quietly. The last calendar ranges, Due soon, Classes and class pages are saved on the device (IndexedDB) for offline, with an "Offline" tag; offline, other edits are disabled. The saved copy belongs to one user and is cleared on sign-out.

- Popups (sheets and dialogs) close only with their ×, never on a backdrop click or Escape.
- In-app notifications are one toast format at the bottom: no close button; they leave when the countdown in their action button (Undo, View) runs out, and hover or focus refills and holds it. Quick-add Undo and the Undo after approving one Inbox item take the item's (class's) color; everything else is the base yellow.

## Rules

- **$0 only.** Don't add paid services or anything that needs a paid tier.
- **Multi-user from day one.** Every user-owned row has a `user_id`; every query is scoped to the signed-in user.
- **Imports never write to the calendar directly.** Canvas and syllabus results go to the review list. Quick adds write immediately and support undo; offline they wait in a queue on the device and are sent once back online.
- **Show only filled fields** in popups and pages.
- **Completion:** completed items render faded and are excluded from the ICS feed. Class completion is per occurrence date.
- **Classes are stored as recurring patterns**, not one row per meeting.
- **Time:** store UTC; render in the user's timezone.
- **Secrets stay server-side:** Canvas feed links (encrypted at rest), quick-add API keys and ICS feed tokens are never sent to the client; ICS and quick-add tokens must be resettable.
- **Mobile-first:** everything must work in an iPhone Home Screen PWA and a laptop browser.
- **Stay minimal:** prefer fewer dependencies and fewer screens.

## Not in v1

Share Time, reminders, voice edits/queries, importing outside calendars, reflection, monthly to-do, days off, busy-day hints, cross-user sharing.