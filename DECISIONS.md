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

## Quick add
- **Parsers return local date + time strings**; the server converts them with the user's timezone. chrono gets a reference date whose machine-local fields equal the user's wall time, so it works on a UTC server.
- **Gemini failures fall back to the rule parser** (bad key, quota, network, malformed output), so quick add never breaks because of AI.
- **Gemini is called with plain `fetch`** and a JSON response schema; default model `gemini-2.5-flash`, override with `GEMINI_MODEL`.
- **Missing pieces:** no date → today; no time → learned time if consistent, else the next full hour; no duration → learned, else 60 min. Coursework with no time is due 23:59 (exams 09:00).
- **Learned defaults also copy the color** of the matching past events (cheap, and keeps "Parties" purple). Listed in the "filled" note so a wrong guess is visible.
- **Coursework needs a coursework word and a class match** (course code like "CS 3500"/"cs3500", or a distinctive name word of 5+ letters, ignoring generic words like "design"). Otherwise the item is an event.
- **The quick-add endpoint accepts either a session JWT (in-app bar) or the quick-add token**. Token requests use the service client, so server code always filters by `user_id` explicitly.
- **Laptop voice input** uses the browser's Web Speech API when available (mic button); iPhone voice goes through the Shortcut's dictation.
- **Notification/toast links open the item** with `/?view=day&date=…&open=<item key>`.

## Canvas + review
- **Canvas connects through the Calendar Feed link, not a token** (Ethan, 2026-12-15): Northeastern tokens expire every 30 days; the feed link doesn't. Costs: no submission status (no completion from Canvas), type guessed from the name, and only what Canvas's feed holds (past 30 days to a year ahead, up to 1,000 items). The link is stored encrypted like the token was. The server only fetches https `/feeds/calendars/user_….ics` links on a named host, with redirects refused.
- **Canvas item links point at the assignment** (`/courses/<c>/assignments/<a>`), built from the feed's ids, because the feed's own URL changes with the due month.
- **Course names in Settings are Canvas course codes**: the feed only carries the code in brackets after each title.
- **No `api/canvas-courses` endpoint** (it was in the plan): the course list lives in `canvas_courses`, which the browser reads and updates (matching) directly under RLS. One less endpoint.
- **Courses are auto-matched once by course code** ("CS 3500" ↔ a class named "CS 3500 …") on first sight; anything else waits as "Don't import" until matched in Settings. Assignments of unmatched courses are skipped, not queued.
- **Exam names beat quiz type**: a Canvas quiz named "Midterm" is classified as an exam.
- **Change detection uses a fingerprint** of title, due date, kind and URL. Submission state is not part of it, so submitting doesn't create a review item; it completes the stored item directly (and a brand-new already-submitted item arrives pre-completed when approved).
- **A fingerprint already pending, rejected or approved is never re-queued.** This keeps rejected items hidden until Canvas changes them, and also means an approved item you later delete doesn't come back unless Canvas changes it.
- **A newer Canvas version replaces an older one still pending** in the review list.
- **"Approve all" approves everything except likely duplicates, which it rejects** ("reject pre-selected"); each duplicate row also shows Reject first with "Approve anyway".
- **Edits before approval are validated per kind** with Zod (`shared/review.ts`). IDs are validated as GUIDs, not strict RFC UUIDs, because the seed uses readable fixed IDs.
- **Sync always runs with the service client** (it needs the encrypted token); every query filters by `user_id`.
- **The daily cron syncs users with a saved feed link**; with `CANVAS_USE_FIXTURES=true` it syncs everyone (local dev).

## Syllabus
- **The browser uploads the PDF straight to the private bucket** (`<user_id>/<class_id>/<file>`, storage RLS), then calls `POST /api/syllabus`, which downloads it with the user's JWT. The server refuses paths outside that class's folder.
- **Gemini reads the PDF itself** (inline PDF part) when a key is set; otherwise unpdf extracts text and line-based rules find: instructor line, first email/phone, "office hours" lines (days + time range + "in <place>"), and exam/midterm/final/test lines with a chrono-parsable date (lines with "%" are skipped as grading tables). Years are inferred from the class start date.
- **Exams with no stated time default to 09:00** for the review item (editable before approving).
- **Duplicates:** a syllabus exam on the same local date as a Canvas exam of the same class (already on the calendar, or still pending in review) is tagged. Only exams are compared.
- **Re-uploading a syllabus doesn't re-queue** findings already in the review list (any status), keyed by class + kind + date/title.
- **Approving teacher contact fills only the fields found**; it never blanks out what's already on the class.

## ICS feed
- **Recurring items use `DTSTART;TZID=<IANA zone>` + `RRULE` + `EXDATE`** (completed dates) with no `VTIMEZONE` block. Apple and Google Calendar resolve IANA zone names; this keeps the feed small. If a client ever shows times shifted, adding a generated VTIMEZONE is the fix.
- **Durations use `DURATION`** instead of `DTEND`, which covers multi-day events too. Due-time items (assignments, quizzes, projects) are 15-minute events titled "Due: …" at the due time; exams use their length (default 60 min).
- **The feed includes all items, not a date window** (small scale). `REFRESH-INTERVAL`/`X-PUBLISHED-TTL` ask clients to refresh every 6 hours (Google refreshes on its own schedule regardless).
- **Office hours are not in the feed** (class page only, per CLAUDE.md).
- **Unknown/old tokens get 404**, not 401, so the URL doesn't reveal anything.
- **Settings shows the link once when made**, plus a `webcal:` link for one-tap Apple subscribe.

## Scratch pad + PWA
- **The scratch pad lives in `profiles.scratch_pad`** (one note per user), saved 600 ms after typing stops and flushed on close. The button is disabled until the profile has loaded, so an empty pad can never overwrite the saved note.
- **Push subscriptions are stored now** (`push_subscriptions`, upsert per device endpoint); sending is still the log stub. Local VAPID keys were generated into `.env` (not committed) so the subscribe flow works locally; production needs its own keys (NEEDS_ETHAN).
- **Headless test browsers can't test push** (Playwright's Chromium context is incognito, which has no Push API), so push is verified only up to the permission/subscribe call.
- **Vite config env handling:** real environment variables win over `.env`; `.env` values refresh on every config reload; `VITE_` vars are left to Vite. (Before, a stale empty value could stick until the dev server was restarted.)

## Suggested changes (not applied; rule 4)
- **CLAUDE.md:** mention `npm run check` as the one command to run before committing, and that integration/e2e tests write to the dev user's data (`npm run db:reset` restores the seed).
- **PRD.md:** the open questions at the bottom were all answered (see "Product decisions" in CLAUDE.md); they could be ticked off.
- **Project folder in OneDrive:** `node_modules` and Playwright's browser (~150 MB) sync to OneDrive. Consider moving the project out of OneDrive, or excluding `node_modules`.
