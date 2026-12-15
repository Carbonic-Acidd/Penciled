# StayAhead: local prototype plan

## Context

StayAhead is a minimal student calendar PWA (see `PRD.md` and `CLAUDE.md`). This phase builds a **working local prototype** with plain UI and as many PRD v1 features as possible. Everything runs on the local Supabase stack. AI and Canvas use real clients when a key or token is present and fall back to local versions otherwise. Push is stubbed. Ethan will be away, so the plan has to be complete enough to run on its own. The stack and product decisions are recorded in `CLAUDE.md`.

**The first action after approval is saving this plan to `PLAN.md`.**

## Autonomous rules (copied word for word)

1. Do not ask me questions. If something is unclear, choose the simplest option that fits PRD.md and CLAUDE.md, note it in DECISIONS.md, and keep going.
2. After each milestone: run typecheck, lint and tests; fix failures; commit with a clear message; update PROGRESS.md (what works, what is stubbed, how to run it).
3. Anything that needs me (keys, accounts, decisions you can't make): stub it, add it to NEEDS_ETHAN.md, and move on.
4. Never: add paid services, deploy, push to a remote, touch anything outside this folder, or edit the rules in CLAUDE.md or PRD.md. Put suggested changes in DECISIONS.md instead.
5. Don't stop early. Work through every milestone. Finish with a final pass: run the app with seed data, check each key flow in PRD.md, and write a summary at the top of PROGRESS.md.

Notes on rule 4:
- Docker and `npx supabase start` are sanctioned by Ethan.
- Playwright browsers install inside the project (`PLAYWRIGHT_BROWSERS_PATH=0`) so nothing is written outside the folder.

## Dependencies (complete list)

- **Runtime:** react, react-dom, @supabase/supabase-js, zod, chrono-node, unpdf.
- **Dev:** vite, @vitejs/plugin-react, vite-plugin-pwa, typescript, vitest, @playwright/test, eslint, typescript-eslint, eslint-plugin-react-hooks, supabase (the CLI, pinned locally).
- **No router library:** a ~30-line pathname router in `src/lib/router.ts`, plus an SPA rewrite in `vercel.json`.
- **No Gemini SDK:** plain `fetch` to the REST API with a JSON response schema.
- **No date library:** time-zone math uses `Intl`, tested across DST.

## Folder structure

```
api/                         thin Vercel Functions (export GET/POST(request: Request))
  health.ts
  quick-add.ts               POST: bearer quick-add token or Supabase JWT
  ics.ts                     GET ?token=… → text/calendar
  canvas-sync.ts             POST: sync now / sync on open (JWT)
  canvas-courses.ts          GET: list Canvas courses for matching (JWT)
  canvas-token.ts            POST: save Canvas token + base URL (encrypted)
  tokens.ts                  POST {purpose: 'ics'|'quick_add'}: reset, returns the plaintext once
  syllabus.ts                POST {classId, path}: extract from the uploaded PDF → review items
  review.ts                  POST {action, ids, edits}: approve/reject (single or bulk)
  cron/canvas-sync.ts        GET: daily cron for all users (CRON_SECRET)
server/                      all real logic, unit tested
  auth.ts                    request → {userId, db}; JWT client (RLS) or token → service client scoped by user_id
  supabase.ts                createUserClient(jwt), createServiceClient()
  crypto.ts                  AES-256-GCM encrypt/decrypt (Canvas token), sha256 token hashing
  tokens.ts                  issue/reset/verify per-purpose tokens
  http.ts                    json(), error(), zod body parsing
  quick-add/                 parser.ts (interface + picker), parse-rule.ts (chrono), parse-gemini.ts,
                             learned-defaults.ts, quick-add.ts (orchestration → insert + push)
  canvas/                    client.ts (interface + picker), client-http.ts, client-fixture.ts,
                             fixtures/*.json, classify.ts, diff.ts, sync.ts
  syllabus/                  extract-text.ts (unpdf), extractor.ts (interface + picker),
                             extract-rule.ts, extract-gemini.ts, syllabus.ts, duplicates.ts
  review/apply.ts            approve/reject → coursework / class / class_patterns writes
  ics/build-ics.ts           VCALENDAR with RRULE + EXDATE, VTIMEZONE-free (TZID + UTC)
  push/                      sender.ts (interface + picker), log-sender.ts
  dev/vite-api.ts            dev-only Vite middleware: /api/* → api/*.ts handlers via ssrLoadModule
shared/
  database.types.ts          generated (`npm run db:types`)
  schemas.ts                 Zod: API bodies, quick-add result, review payloads, syllabus extraction
  time.ts                    zonedToUtc / utcToZoned / weekday helpers (Intl)
  recurrence.ts              expand classes + weekly events into occurrences for a range
  completion.ts              isOccurrenceCompleted, rules for faded rendering & ICS exclusion
src/
  app/                       main.tsx, app.tsx (shell, nav, router outlet, auth gate), styles.css
  lib/                       supabase.ts (anon client), router.ts, api.ts (fetch with JWT),
                             use-profile.ts, use-saved-colors.ts
  components/                modal.tsx, color-picker.tsx, toast.tsx, field.tsx (generic only)
  features/
    auth/                    login page, use-session
    calendar/                month/week/day views, nav + swipe + today, type toggles, item popup
                             (complete/undo/edit/open class/Canvas link)
    events/                  event form (repeat once/weekly/multi-day, color, location/notes/link)
    coursework/              coursework form (kind, class, due, duration, progress, details)
    classes/                 classes list, class page (upcoming coursework, syllabus upload,
                             office hours, contact), class form with patterns, semesters, archive page
    quick-add/               quick-add bar + result toast with undo
    review/                  review list: approve/reject single + all, edit before approve
    settings/                timezone, Canvas token + course matching + Sync now, ICS link reset,
                             quick-add token reset + Shortcut steps, saved colors, enable push
    scratch-pad/             subtle button + popup, autosave (debounced)
supabase/
  config.toml, migrations/*.sql, seed.sql
tests/
  e2e/smoke.spec.ts          Playwright
  integration/*.test.ts      Vitest against local Supabase (skipped with a message if not running)
  (unit tests sit next to code as *.test.ts)
docs/ios-shortcut.md
vercel.json, vite.config.ts, .env.example, PLAN.md, PROGRESS.md, DECISIONS.md, NEEDS_ETHAN.md
```

Features never import from each other. They talk through routes (for example, the popup's Edit button navigates to `/events/:id/edit`) and through `src/lib`. Plain CRUD (classes, events, coursework, colors, completions, scratch pad, push subscriptions) goes straight from the browser through supabase-js under RLS. Anything that needs secrets, AI, Canvas, ICS or review application goes through `api/` → `server/`.

## Data model (Supabase Postgres, every table has RLS `user_id = auth.uid()`)

Times stored as `timestamptz` (UTC). Recurring patterns store **local wall-clock `time` + weekdays** and expand in the user's timezone, which is the only way to stay correct across DST. Calendar-date-only fields use `date`. Both choices are recorded in DECISIONS.md.

| Table | Columns (besides `id uuid pk`, `user_id uuid → auth.users`, `created_at`, `updated_at`) |
|---|---|
| `profiles` | `user_id` pk; `timezone` (default America/New_York); `canvas_base_url` (default https://northeastern.instructure.com); `hidden_types text[]`; `scratch_pad text`; `last_canvas_sync_at timestamptz` |
| `user_secrets` | `user_id` pk; `canvas_token_encrypted`; `quick_add_token_hash`; `ics_token_hash`. **RLS on with no policies**, so only the service role can read it |
| `semesters` | `name`, `start_date`, `end_date`, `is_archived`. Archived = `is_archived OR end_date < today`, computed on read, so no job is needed |
| `classes` | `semester_id`, `name`, `teacher`, `teacher_email`, `teacher_phone`, `location`, `color`, `start_date`, `end_date`, `syllabus_path` |
| `class_patterns` | `class_id`, `kind` ('meeting' \| 'office_hours'), `weekdays smallint[]` (0 = Sun), `start_time time`, `end_time time`, `location` |
| `coursework` | `class_id` (required), `kind` (assignment \| quiz \| exam \| project), `title`, `due_at`, `duration_minutes` (exams), `details`, `progress smallint` (projects), `is_completed`, `completed_at`, `source` (manual \| quick_add \| canvas \| syllabus), `is_edited`, `canvas_assignment_id bigint`, `canvas_url`, `canvas_fingerprint`; unique (`user_id`, `canvas_assignment_id`) |
| `events` | `title`, `starts_at`, `duration_minutes` (multi-day = duration over 24h, so no separate "span" type), `repeat` ('once' \| 'weekly'), `weekdays smallint[]`, `repeat_until date`, `color`, `location`, `notes`, `link`, `is_completed` (once only), `source`, `is_edited` |
| `occurrence_completions` | `class_id` or `event_id` (check: exactly one), `occurrence_date date`; unique per item + date |
| `saved_colors` | `name`, `hex` |
| `canvas_courses` | `canvas_course_id bigint`, `name`, `class_id` (null until matched); unique (`user_id`, `canvas_course_id`) |
| `review_items` | `source` (canvas \| syllabus), `kind` (coursework_new \| coursework_change \| office_hours \| teacher_contact), `class_id`, `coursework_id` (for changes), `external_key`, `fingerprint`, `payload jsonb`, `previous jsonb`, `status` (pending \| approved \| rejected), `is_likely_duplicate`, `duplicate_of_coursework_id`, `decided_at` |
| `push_subscriptions` | `endpoint`, `p256dh`, `auth` |

- **Storage:** a private bucket `syllabi`. Path `<user_id>/<class_id>/<filename>`. Storage policies allow access only where the first folder = `auth.uid()`.
- **Tokens:** high-entropy random tokens, looked up by sha256 hash (indexed) and shown once on reset. The ICS URL is `/api/ics?token=…`.
- **Seed:** `dev@stayahead.local` and `other@stayahead.local` (password `password123`), inserted into `auth.users` and `auth.identities`. Also one semester, 3 classes (one with lecture + lab patterns and office hours), events including "Generate club meeting" history for learned defaults, some coursework and 2 saved colors.

## Key logic

- **Recurrence (`shared/recurrence.ts`):** `expandOccurrences(items, rangeStart, rangeEnd, tz)` returns `{source, id, date, startsAt, endsAt}`.
  - Classes: each meeting pattern × each weekday between the class start and end dates.
  - Weekly events: from the first occurrence until `repeat_until`.
  - Local wall time is converted to UTC per date, so 2pm stays 2pm across DST.
- **Completion (`shared/completion.ts`):**
  - Coursework and once-events use `is_completed`.
  - Classes and weekly events check `occurrence_completions` for that date.
  - Completed items render faded and are excluded from ICS.
- **ICS:**
  - Classes: one VEVENT per meeting pattern, `RRULE:FREQ=WEEKLY;BYDAY=…;UNTIL=…`, `DTSTART;TZID=<user tz>`, and `EXDATE;TZID` for completed dates. A minimal VTIMEZONE is not needed, because Apple and Google resolve IANA TZIDs; this is noted in DECISIONS.
  - Weekly events work the same way.
  - Once-events and coursework: one VEVENT in UTC. Due-time items become 15-minute events at the due time.
  - Completed items are omitted. Line folding and escaping are tested.
- **Quick add:**
  1. Strip only a leading add/create/schedule.
  2. The parser (Gemini if `GEMINI_API_KEY` is set, else chrono) returns `{kind, title, startsAt?, durationMinutes?, location?, classHint?}`.
  3. If the sentence names a coursework kind and matches one of the user's class names, it becomes coursework. Otherwise it's an event.
  4. Learned defaults fill missing fields from past events with the same normalized title.
  5. Insert with `source='quick_add'`.
  6. Push "Added: …" with an undo link, then return the summary plus the filled fields.
  - Undo = delete; allowed while `is_edited = false`.
- **Canvas sync:**
  1. List the courses and assignments (with `include[]=submission`).
  2. Classify each one: online_quiz → quiz; exam/midterm/final in the name → exam; otherwise assignment.
  3. Fingerprint `{title, due_at, kind, url}`.
  4. Diff against stored coursework and the latest review item per `external_key`:
     - Unseen → `coursework_new`.
     - Changed versus approved coursework → `coursework_change`.
     - Same fingerprint as a pending or rejected item → skip (rejected stays hidden until Canvas changes it).
     - Submitted or graded with existing coursework → set `is_completed` directly.
  5. Items from unmatched courses wait until the course is matched.
  6. Update `last_canvas_sync_at` and push "N items to review".
  - The client calls sync on open if the last sync was more than 6h ago (fire-and-forget).
- **Syllabus:** the browser uploads to Storage, then `POST /api/syllabus` runs:
  1. The server downloads the PDF with the user's JWT and extracts text with unpdf.
  2. The extractor (Gemini, or the rule-based fallback: emails, phone numbers, "office hours" lines with day/time, "exam/midterm/final" lines with dates via chrono) returns exams, office hours and contact details.
  3. Everything found becomes review items.
  - An exam on the same class and date as Canvas coursework is flagged `is_likely_duplicate`, and the UI pre-selects reject.

## Swappable services and how to swap them later

| Service | Now (local) | Swap to real |
|---|---|---|
| Database + auth | `npx supabase start` | Create a free Supabase project, `npx supabase link`, `npx supabase db push`. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` in Vercel. Don't run seed.sql. |
| File storage | Local Supabase Storage bucket from the migration | Same migration creates the bucket on the hosted project; nothing to change |
| AI | `server/quick-add/parser.ts` and `server/syllabus/extractor.ts` pick the rule-based version when `GEMINI_API_KEY` is missing | Set `GEMINI_API_KEY` (and optionally `GEMINI_MODEL`) |
| Canvas | `server/canvas/client.ts`: a user with a saved token gets the HTTP client; otherwise the fixture client if `CANVAS_USE_FIXTURES=true` | User pastes a token in Settings; set `CANVAS_USE_FIXTURES=false` in production |
| Web push | `server/push/sender.ts` → `log-sender.ts` (console log of the payload) | `npx web-push generate-vapid-keys`, set `VITE_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`, add `web-push`, write `web-push-sender.ts`, pick it in `sender.ts` when keys are set |
| Cron | `vercel.json` cron → `/api/cron/canvas-sync`; locally call it with curl and the `CRON_SECRET` header | Set `CRON_SECRET` in Vercel |
| Token encryption | `TOKEN_ENCRYPTION_KEY` (32-byte base64) in `.env` | Generate a fresh key for production |

## Milestones (the app runs and tests pass after each one)

- **M0 Scaffold**
  - Vite + React + TS + vite-plugin-pwa, ESLint, Vitest, Playwright config, `supabase init`.
  - Dev API middleware + `api/health.ts`, `.env.example`, `vercel.json`.
  - Scripts: `dev`, `typecheck`, `lint`, `test`, `test:e2e`, `db:start`, `db:reset`, `db:types`.
  - PROGRESS/DECISIONS/NEEDS_ETHAN files.
  - Commit the CLAUDE.md, PRD.md and PLAN.md changes and the `Untitled-1.py` deletion.
- **M1 Schema + auth**
  - All migrations, RLS policies and the storage bucket and policies, plus seed and generated types.
  - Login screen, auth gate, sign out.
  - Integration test: user B can't read or update user A's rows in every table and in storage.
- **M2 Core logic**
  - `shared/time.ts`, `recurrence.ts`, `completion.ts`.
  - Unit tests, including the DST weeks (2026-03-08 and 2026-11-01, America/New_York).
- **M3 Calendar**
  - Month (home), week and day views, arrows, swipe and Today.
  - Type toggles saved to `profiles.hidden_types`.
  - Due-time markers versus blocks, faded completed items.
  - Popup with filled fields only, Complete/Undo, Edit, Open class, Canvas link.
- **M4 Data entry**
  - Semesters, classes with multiple patterns and office hours, class page, classes list, archive page ("Archive now").
  - Event form (once, weekly with until, multi-day), coursework form (progress for projects).
  - Saved colors (first in every picker).
- **M5 Quick add**
  - Rule parser + Gemini parser, learned defaults, `api/quick-add` (bearer token or JWT).
  - In-app bar, toast with undo, push stub.
  - Settings: quick-add token reset. `docs/ios-shortcut.md`.
  - Tests: "Generate club meeting Wednesday 7pm in Curry" → title "Generate club meeting", Wed 19:00, location Curry; trigger stripping; learned defaults.
- **M6 Canvas + review**
  - Fixture and HTTP clients, classify/diff/sync, `api/canvas-*`, the cron endpoint, sync on open.
  - Course matching in Settings.
  - Review page: approve/reject single and all, edit before approve. `server/review/apply.ts`.
  - Tests: diff (new, changed, unchanged, rejected-stays-hidden, completion) and apply.
- **M7 Syllabus**
  - Upload on the class page, `api/syllabus`, unpdf + rule extractor + Gemini extractor, duplicate tagging.
  - Tests use a small fixture PDF generated in the test.
- **M8 ICS feed**
  - `server/ics/build-ics.ts`, `api/ics`, ICS token reset + copyable link in Settings.
  - Tests: RRULE/EXDATE, completion exclusion, DST, escaping/folding.
- **M9 Scratch pad + PWA**
  - Scratch pad popup with autosave.
  - Manifest + service worker, "Enable notifications" (stores the subscription), review-item push via the stub.
- **M10 Final pass**
  - Playwright smoke test: login → month view → quick add + undo → Sync now (fixtures) → approve all → item on calendar → complete → faded → ICS excludes it.
  - Run the app with seed data and walk every PRD key flow (semester setup, quick add, daily use).
  - Write the summary at the top of PROGRESS.md.

If Docker or Supabase won't start: log it in NEEDS_ETHAN.md, mark the integration tests as skipped, and keep building the logic and UI against fixtures.

## Verification

- After each milestone: `npm run typecheck && npm run lint && npm test` (unit tests + integration tests when Supabase is up). From M10: `npm run test:e2e`.
- Manual run: `npm run db:start && npm run db:reset && npm run dev`, then sign in as `dev@stayahead.local` / `password123`.
- Quick add over HTTP: `curl -X POST localhost:5173/api/quick-add -H "Authorization: Bearer <token>" -d '{"text":"Generate club meeting Wednesday 7pm in Curry"}'`.
- ICS: `curl localhost:5173/api/ics?token=<token>`, checked by tests and by eye for RRULE/EXDATE.
- Cron: `curl -H "Authorization: Bearer $CRON_SECRET" localhost:5173/api/cron/canvas-sync`.
