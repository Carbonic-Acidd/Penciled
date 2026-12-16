# Progress

## Summary (final pass, 2026-12-15)

**All milestones M0–M10 are done.** The prototype runs locally on the full Supabase stack, and every PRD v1 feature is in place, some with stubs (see below). `npm run check` passes: typecheck, lint, and 98 unit + integration tests. The Playwright smoke test (`npm run test:e2e`) also passes.

**Checked by running the app on fresh seed data** (browser + HTTP):
- **Daily use:** opens to the month view. A background Canvas sync on open fills the review badge. Type toggles hide and show items. Completing a class marks only that day's meeting, which fades. Week and day views work. A class popup opens its class page. The scratch pad keeps its note.
- **Semester setup:**
  - Added a semester and a class with a weekly pattern.
  - Canvas courses auto-matched by course code; the orientation course stayed "Don't import".
  - The syllabus upload found an exam, office hours and contact, and tagged the final as a likely Canvas duplicate.
  - One review pass ("Approve all", duplicate rejected) put everything on the class page and calendar. Office hours and the teacher landed on the class.
- **Quick add on the go:** `POST /api/quick-add` with the quick-add token returned "Generate club meeting · Wed 7pm–8pm · Curry". "Generate" was kept, and a coursework sentence became a quiz on CS 3500. The push stub logged "Added: …" with an open-and-undo link. A bad token gets 401.
- **ICS:** `/api/ics?token=…` serves `text/calendar` with RRULEs. The completed class meeting appears as an EXDATE, and completed items are left out.
- **Cron:** `/api/cron/canvas-sync` syncs all users with the right secret; a wrong one gets 401.

**Stubbed or local-only:**
- **Web push sending:** logs to the server console. Subscriptions are stored, though.
- **Canvas:** reads each user's Canvas Calendar Feed link (switched from tokens on 2026-12-15). Built-in fixture feed locally until a link is saved. Semesters (current or archived) open on their own page to edit, archive or unarchive.
- **AI:** chrono and rule-based parsing until `GEMINI_API_KEY` is set. The Gemini path is written but untested without a key.
- **Hosting:** everything runs on local Supabase.

Swap steps are in PLAN.md ("Swappable services"). What needs you is in NEEDS_ETHAN.md, and every judgment call is in DECISIONS.md.

**Known limits:**
- The UI is deliberately plain.
- Week and day views are lists, not hour grids.
- The integration and e2e tests write to the dev user's data, so run `npm run db:reset` to get the clean seed back.

## How to run

```sh
npm install
npm run db:start      # local Supabase in Docker (first run pulls images)
cp .env.example .env  # then fill keys from `npx supabase status`
npm run db:reset      # apply migrations + seed
npm run dev           # http://localhost:5173, sign in as dev@stayahead.local / password123
```

Checks: `npm run check` (typecheck + lint + unit and integration tests; integration tests skip if Supabase is down).
Smoke test: `npm run e2e:install` once, then `npm run test:e2e` (starts the dev server if needed).
Cron locally: `curl -H "Authorization: Bearer <CRON_SECRET from .env>" localhost:5173/api/cron/canvas-sync`.

## Milestones

- [x] **M0 Scaffold:** Vite + React + TS PWA, dev `/api/*` middleware (`api/health.ts`), ESLint, Vitest, Playwright config, local Supabase config.
- [x] **M1 Schema + auth:** full schema (`supabase/migrations`), RLS on every table + composite FKs so rows can't reference another user's rows, private `syllabi` bucket with per-user folder policies, seed (2 users, a semester, 3 classes, coursework, events), generated types, email/password login. Integration test `tests/integration/rls.test.ts` proves user B can't read/change/delete user A's rows in any table or in storage.
- [x] **M2 Core logic:** `shared/time.ts` (Intl time-zone math), `shared/recurrence.ts` (class patterns + weekly/multi-day events → occurrences), `shared/completion.ts` (per-date vs whole-item completion). Unit tests cover both 2026 DST changes.
- [x] **M3 Calendar:** month (home), week and day views; arrows, swipe, Today; type toggles saved per user; assignments/quizzes/projects as small markers, classes/exams/events as blocks; completed items faded; popup with only filled fields, Complete/Undo complete (per date for classes and weekly events), Edit, Open class, class link, Canvas link, Undo add (quick-add items).
- [x] **M4 Data entry:** semesters (add, "Archive now", auto-archive after end date, Archive page with unarchive); classes with several weekly meeting patterns (own days, times, optional location), office hours, teacher contact, color; class page (meetings, contact, office hours, syllabus link, upcoming coursework); event form (once, weekly on chosen days with optional until, multi-day); coursework form (assignment/quiz/exam/project, exam length, project %); saved colors shown first in every picker, saved from the picker.
- [x] **M5 Quick add:** `POST /api/quick-add` (session JWT or per-user quick-add token, stored hashed, resettable in Settings); chrono rule parser (strips only add/create/schedule; "Generate club meeting…" keeps its name), Gemini parser when `GEMINI_API_KEY` is set with automatic fallback; learned defaults (location, duration, consistent time, color) from same-named past events; coursework when a coursework word + class match; in-app bar with mic (Web Speech), toast with Undo; popup "Undo add" until edited; push stub logs "Added: …"; Settings page (timezone, quick-add token, saved colors); `docs/ios-shortcut.md`.
- [x] **M6 Canvas + review:** Canvas client interface with real HTTP client (token saved encrypted, checked against Canvas before saving) and built-in fixtures; courses stored and auto-matched by course code, re-matchable in Settings; diff by fingerprint (new → review, changed → review with old values, rejected stays hidden, submitted → completed directly); "Sync now", background sync on app open if >6h old, daily cron endpoint; review page (approve/reject one or all, edit before approving, duplicate handling) and a pending-count badge in the nav.
- [x] **M7 Syllabus:** upload on the class page (private per-user storage), server reads it (Gemini with the PDF when keyed, else unpdf + rules) for exams, office hours and teacher contact; everything goes to the review list; syllabus exams on the same date as a Canvas exam are tagged "likely duplicate" with Reject first; approving office hours adds them to the class page, approving contact fills the class's teacher fields.
- [x] **M8 ICS feed:** `GET /api/ics?token=…` (per-user ICS token, stored hashed, separate from the quick-add token, resettable in Settings); classes and weekly events as RRULE with EXDATE for completed dates; completed one-off events and coursework left out; DST-safe local times; tests cover RRULE/EXDATE, DST, escaping and folding.
- [x] **M9 Scratch pad + PWA:** scratch pad (corner ✎ button, popup, autosave); PWA manifest + generated service worker (app shell precache, push and notification-click handlers in `public/push-sw.js`); "Turn on notifications" in Settings stores the device's push subscription; iPhone Home Screen hint; quick-add and review pushes go through the push interface (currently logged on the server).
- [x] **M10 Final pass:** Playwright smoke test (`tests/e2e/smoke.spec.ts`): login → quick add + undo → Sync now → approve all → item on calendar → complete → faded → ICS excludes it. Walked every PRD key flow on fresh seed data (see Summary). Fixed along the way: combined "Approve all" status message, data-independent ICS test.
