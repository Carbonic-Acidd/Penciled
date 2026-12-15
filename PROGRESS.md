# Progress

## How to run

```sh
npm install
npm run db:start      # local Supabase in Docker (first run pulls images)
cp .env.example .env  # then fill keys from `npx supabase status`
npm run db:reset      # apply migrations + seed
npm run dev           # http://localhost:5173, sign in as dev@stayahead.local / password123
```

Checks: `npm run check` (typecheck + lint + unit and integration tests).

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
