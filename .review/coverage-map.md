# Feature to test map (Phase 0)

Unit = `*.test.ts` next to the code. Int = `tests/integration/`. E2E = `tests/e2e/`. New in Phase 0 marked (new).

| Feature | Tests | Gap |
|---|---|---|
| Sign in, sign up, sign out | E2E auth-and-forms, core; offline (sign-out clears the cache) | none |
| API auth (session JWT, quick-add and ICS keys) | Int tokens, quick-add, ics, api-endpoints (new: 401 on every session endpoint) | `server/auth.ts` has no direct unit test |
| Data isolation (RLS, storage) | Int rls (new: every table: read/update/delete, insert as A, move row to A, all 9 composite FKs by insert and update, signed-out client, user_secrets writes); cross-user checks in quick-add, ics, tokens, syllabus, api-endpoints | none known |
| Calendar month, week, day, list; turning; due soon | Unit build-items, month-marks, range, turn; E2E core | `use-calendar-data.ts` (fetch + realtime) only via E2E |
| Times, DST, 11:59pm work | Unit time, recurrence, build-items, build-ics (new: 2027-03-14 and 2027-11-07, local midnight, 02:30 missing, 01:30 repeated, 11:59pm); E2E core week view | ICS end time of 11:59pm work (see phase0-bugs.md) |
| Complete / undo per item and per class meeting | Unit completion, build-items, build-ics; E2E core | none |
| Exam or quiz takes a class meeting's slot | Unit replace-class, build-items, build-ics; Int canvas-review, ics, syllabus; E2E core | none |
| Events form (one-off, weekly, multi-day, link) | Unit recurrence, with-scheme; E2E core | none |
| Coursework form, project progress | Unit progress-value; E2E auth-and-forms, core | none |
| Classes, semesters, class page | Unit class-info; E2E core | archive / unarchive semester has no test (UI-only Supabase calls) |
| New class from syllabus | Unit class-draft, extract-rule, extract-gemini, extract-text; Int api-endpoints (new: drafts-folder check); E2E core | full draft happy path only in E2E |
| Syllabus import to Inbox | Unit shared/syllabus; Int syllabus | none |
| Canvas feed link (save, hint, disconnect) | Unit canvas/feed (checkFeedUrl, feedHint); Int api-endpoints (new: link never returned, bad links refused, null disconnects); E2E core (mocked) | `fetchFeed` network path untested by design |
| Canvas sync (Sync now, on open, daily cron) | Unit canvas/diff, canvas/feed; Int canvas-review, api-endpoints (new: on-open skip within 6h, cron secret) | `syncAllUsers` (cron body) untested |
| Inbox: approve, reject, undo, edits | Unit shared/review; Int canvas-review, syllabus, api-endpoints (new: B can't decide A's items); E2E core | none |
| Quick add (add, cancel, move, edit, done, many at once, undo) | Unit server/quick-add/* (20 files), shared/quick-add; Int quick-add*, 5 files; E2E core, offline, smoke | none |
| Quick-add key and iPhone Shortcut setup | Int tokens, quick-add; E2E shortcut-setup | none |
| ICS subscription feed | Unit build-ics; Int ics; E2E smoke | no VTIMEZONE (see phase0-bugs.md) |
| Push notifications | Unit push/sender | subscribe / unsubscribe in Settings untested (needs browser push) |
| Settings: theme, hidden types, timezone | E2E core | timezone change has no test |
| Scratch pad | E2E core | none |
| Saved colors, color picker | Unit color; Int saved-colors; E2E auth-and-forms | none |
| Offline: cached calendar, queued quick adds | Unit cache, outbox, erase; E2E offline | none |
| Phone sketch keyboard | Unit keyboard-text, keyboard-words | none |
| Popups, status bar, motion | Unit spring, styles; E2E core | `land.ts`, `settle.ts`, `fab-morph.ts`, `review/leave.ts` animation code untested |
| App auto-update | none | `src/app/auto-update.ts` untested |
| Health check | Int api-endpoints (new) | none |
