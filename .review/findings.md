# Full-repo review: triaged findings (origin/main 0869d87)

- Raw findings: 105 (A1 12, A2 6, A3 8, A4 11, A5 11, A6 13, H1 3, H2 4, S1 8, T1 15, U1 14), plus 1 verifier side note (V4, `PAST` drift). Verifiers rejected none: 70 CONFIRMED, 35 PARTLY.
- After dedupe: 82 entries (81 from the raw findings plus the V4 side note).
- FIX: 61. SKIP: 21.
- By severity after verification (dedupe takes the highest verified severity): critical 0, major 8, minor 42, nit 32.
  - FIX: major 7, minor 32, nit 22. SKIP: major 1, minor 10, nit 10.
- Numbering: FIX entries are numbered in batch order (B1a, B1b, B2a-f, B3, B4). Within a batch, entries raised by 2+ agents come first, then by severity. SKIP entries follow the same ranking.
- Every new migration also gets a matching down migration. Migrations: F04, F06, F14, F24.

## FIX

### Batch B1a: security fixes

### F01: Push subscription survives sign-out; next user on the device gets the previous user's notifications  [major] [security] [raised by: H1-01, A5-03] [2+ agents: yes]
- location: src/lib/sign-out.ts:10-22, src/features/settings/notification-settings.tsx:32-37, server/push/sender.ts:27, public/push-sw.js:3-7
- problem: signOut clears only the cache and outbox. This browser's push_subscriptions row stays, so the server keeps pushing the old user's quick-add summaries to the device. A second user's enable adds a second row on the same endpoint. The kept-words localStorage key is also left behind.
- decision: FIX (batch B1a). Cross-user data on a shared device. It's latent until push is on in production, but the fix is cheap.
- plan: Write the failing unit test first: signOut, with mocked supabase and serviceWorker.pushManager, deletes this endpoint's row and calls unsubscribe() before auth.signOut, and clears the kept-words key. Then do that work inside signOut while the session is still valid. No migration.

### F02: Push endpoints are unvalidated, uncapped and sent without a timeout (SSRF and a cron stall)  [minor] [security] [raised by: A2-02, S1-01 (push part), S1-02] [2+ agents: yes]
- location: server/push/sender.ts:27-35, supabase/migrations/20261215202410_init_schema.sql:187-195, server/canvas/sync.ts:67, :84-86
- problem: Any authenticated user can store any URL as an endpoint. web-push then POSTs to it from the server with no socket timeout, inside the sequential cron loop, so one account can make the server hit arbitrary hosts or stall the cron for everyone.
- decision: FIX (batch B1a). Real server-side request forgery (SSRF) and a cron stall from one account. Latent until push is on, but the fix is small.
- plan: Write failing sender.test cases first: an endpoint that isn't https, or whose host isn't a known push service (FCM, Apple, Mozilla, WNS), is skipped and deleted, and sendNotification receives a `timeout`. Validate the same in the sender. No migration.

### F03: Canvas feed fetch: the SSRF guard checks only the hostname string, and the body size is unbounded  [minor] [security] [raised by: S1-05, A4-11, S1-01 (feed body part)] [2+ agents: yes]
- location: server/canvas/client.ts:10-19, :29-41, api/canvas-feed.ts:28-29
- problem: checkFeedUrl tests only the hostname text, so a name that resolves to a private IP passes. `res.text()` reads a body of any size into memory until the 20 s abort.
- decision: FIX (batch B1a). Cheap hardening of a server fetch of a user-supplied URL.
- plan: Write failing tests first: a hostname whose mocked dns.lookup returns 10.x, 127.x or 169.254.x is refused, and a body over the cap (for example 5 MB, by Content-Length or by streamed bytes) is refused. Add the lookup check and a streamed size cap. No migration. Ignore the sequential-cron part; F02 removes its push half.

### F04: The syllabi bucket has no size or MIME limit (shared free storage)  [minor] [security] [raised by: A2-04, S1-04 (bucket part)] [2+ agents: yes]
- location: supabase/migrations/20261215202410_init_schema.sql:245-249, src/features/classes/syllabus-upload.tsx:19, server/syllabus/syllabus.ts:34-36
- problem: The PDF-only check runs only in the client, and the bucket accepts any file up to the 50 MiB project limit. processSyllabus downloads the whole object and base64-encodes it for Gemini without a size check.
- decision: FIX (batch B1a). One account can fill the free storage tier. The fix is a small migration.
- plan: Write a failing integration test first: uploading a non-PDF, or a file over the limit (for example 10 MB), to `syllabi` is rejected. Add a new migration that sets `file_size_limit` and `allowed_mime_types = '{application/pdf}'` on the bucket, with a down migration that clears both. Also add a size check before the Gemini call. Migration: yes, plus down.

### F05: Production secret files aren't gitignored  [minor] [security] [raised by: A6-02] [2+ agents: no]
- location: .gitignore:4-5
- problem: `.vercel/`, `.env.production`, `.env.production.local` and `.env.development.local` aren't ignored, so one `git add .` after `vercel env pull` would commit secrets.
- decision: FIX (batch B1a). A one-line guard against leaking secrets.
- plan: Add `.vercel/` and `.env.*` to .gitignore, keeping any tracked example file allowed. Check with `git check-ignore`. No test file is needed. No migration.

### F06: set_updated_at has no fixed search_path  [nit] [security] [raised by: A2-06] [2+ agents: no]
- location: supabase/migrations/20261215202410_init_schema.sql:4-8
- problem: The trigger function is created without `set search_path`, which the Supabase security advisor flags.
- decision: FIX (batch B1a). A one-statement migration with no behavior change.
- plan: Add a new migration with `alter function public.set_updated_at() set search_path = ''` (now() resolves through pg_catalog), and a down migration that runs `reset search_path`. The existing integration tests must pass unmodified. Migration: yes, plus down.

### F07: GCM decrypt doesn't pin the auth tag length  [nit] [security] [raised by: S1-08] [2+ agents: no]
- location: server/crypto.ts:30-31
- problem: Without `authTagLength`, a truncated 4-byte tag still decrypts. That only matters to someone who can already write user_secrets.
- decision: FIX (batch B1a). A one-line defense-in-depth fix.
- plan: Write a failing crypto test first: decrypt with a truncated tag throws. Pass `{ authTagLength: 16 }` to createDecipheriv. No migration.

### Batch B1b: missing tests on security paths

### F08: The cron secret check has no test  [minor] [test-gap] [raised by: A1-10, A6-05] [2+ agents: yes]
- location: api/cron/canvas-sync.ts:7-13
- problem: The guard is correct today, but nothing fails if someone breaks it. It guards a service-role sync of every user.
- decision: FIX (batch B1b). A cheap test on an important security path.
- plan: Add a unit test that mocks syncAllUsers. No header, a wrong secret, a same-length wrong secret and an empty CRON_SECRET all return 401. The right bearer runs the sync. The code doesn't change. No migration.

### F09: Nothing tests that the Canvas feed link stays encrypted and never reaches the browser  [minor] [test-gap] [raised by: A6-06] [2+ agents: no]
- location: api/canvas-feed.ts:9-35, tests/e2e/core.spec.ts:182-184
- problem: The only test that touches the endpoint fakes it with page.route, so a regression that returns or stores the plain link would pass CI.
- decision: FIX (batch B1b). This is a CLAUDE.md rule (feed links encrypted at rest) with no test.
- plan: Add an integration test. POST a feed URL, then use a service-role read to check that user_secrets holds ciphertext that isn't the URL. GET returns only connected/hint/usingFixtures, and the URL appears nowhere in it. No migration.

### F10: No test exercises the outbox's per-user filter  [minor] [test-gap] [raised by: A6-07] [2+ agents: no]
- location: src/lib/outbox.ts:15-17, :78-85, src/lib/outbox.test.ts:59-64
- problem: Vitest runs in node without IndexedDB, so `stored()`'s owner filter never runs in a test. That filter is what stops a second account from sending the first account's queued quick adds.
- decision: FIX (batch B1b). A cross-user guard with no test. Cheap if the filter is a pure function.
- plan: Move the owner filter into an exported pure function used by stored(), with no behavior change. Test that another owner's items are dropped. Existing outbox tests must pass unmodified. No new dependency (no fake-indexeddb). No migration.

### F11: No test that /api/review ignores another user's review ids  [nit] [test-gap] [raised by: H1-03] [2+ agents: no]
- location: server/review/apply.ts:115, tests/integration/canvas-review.test.ts
- problem: Every decideReviews test uses the dev user's own items. Nothing proves that approving, rejecting or undoing another user's id is a no-op.
- decision: FIX (batch B1b). A cheap test on the worst-bug class (cross-user data).
- plan: Add an integration test with the second test user from the rls.test helpers. decideReviews(dev, 'approve' | 'reject' | 'undo', [otherUsersId]) changes nothing and writes no coursework. No migration.

### F12: The push sender test's fake DB ignores which user it filters by  [nit] [test-gap] [raised by: A6-10] [2+ agents: no]
- location: server/push/sender.test.ts:15-24, server/push/sender.ts:27, :35
- problem: The fake `eq` ignores its column and value, so dropping `.eq('user_id', …)` from the sender would still pass.
- decision: FIX (batch B1b). Cheap, and it covers a cross-user send path. Do it together with F02's sender tests.
- plan: Make the fake record each eq call and assert `user_id` on both the select and the delete. Existing assertions must keep passing. No migration.

### Batch B2a: correctness, Canvas sync

### F13: Unbounded selects are cut off at PostgREST's 1000-row cap (ICS feed, Canvas history)  [minor] [correctness] [raised by: A1-04, A2-03, A3-04, A4-02] [2+ agents: yes]
- location: server/ics/feed.ts:6-12, server/canvas/sync.ts:50-53, server/canvas/diff.ts:74-75, supabase/config.jsonc:20
- problem: The feed's coursework and completion reads, and the sync's coursework and review_items history reads, have no range. Past 1000 rows, the feed drops items and rejected Canvas items come back.
- decision: FIX (batch B2a). A long-horizon correctness bug with a small fix.
- plan: Write a failing unit test first: a small `selectAll` pager (a `.range()` loop) given a fake query that returns 1000 rows and then 5 returns 1005. Use the pager in feed.ts and sync.ts, and remove the feed.ts shortcut comment. No migration.

### F14: Concurrent Canvas syncs queue every new item twice in the Inbox  [minor] [correctness] [raised by: A1-01, A4-06] [2+ agents: yes]
- location: server/canvas/sync.ts:50-62, api/canvas-sync.ts:14-18, supabase/migrations/20261215202410_init_schema.sql:165-185
- problem: Sync reads its history, diffs, then inserts, with no unique key on (user_id, external_key, fingerprint). An open-time sync that overlaps "Check Canvas" or a second device inserts duplicates. Syllabus processing has the same check-then-insert pattern.
- decision: FIX (batch B2a). Real duplicates the student has to clean up by hand.
- plan: Write a failing integration test first: two syncCanvas calls in parallel on the fixture feed leave exactly one pending row per item. Add a new migration that first deletes duplicate pending rows, keeping the oldest, then creates a partial unique index on (user_id, external_key, fingerprint) where status = 'pending'. Insert with `upsert(..., { onConflict, ignoreDuplicates: true })`. The down migration drops the index. Migration: yes, plus down (it deletes data, see the risk note in the reply).

### F15: Canvas sync ignores read and write errors, then stamps itself as synced  [minor] [correctness] [raised by: A1-02, A4-05, T1-06 (sync part)] [2+ agents: yes]
- location: server/canvas/sync.ts:32-35, :43, :50-53, :57, :63, :82
- problem: The selects take only `data` and fall back to `[]`, and the update and delete calls never check `error`. A failed review_items read re-queues every rejected item, and a failed supersede delete leaves stale pending rows. The run is still stamped and still pushes.
- decision: FIX (batch B2a). One transient failure corrupts the Inbox.
- plan: Write a failing unit test first: with a fake client whose review_items select returns an error, syncCanvas throws and inserts nothing. Throw on every `error` in sync.ts. No migration.

### F16: A Canvas due date that changes and changes back is ignored, and a stale pending change survives  [major] [correctness] [raised by: A4-03] [2+ agents: no]
- location: server/canvas/diff.ts:74-78
- problem: Going A→B→A, `history.some(fp === A)` skips the change, so the calendar keeps B. With B pending and coursework at A, `cw.canvas_fingerprint === fp` continues before the supersede, so the pending B survives, and approving it writes a stale date.
- decision: FIX (batch B2a). The calendar shows the wrong due date with no sign.
- plan: Write failing diff.test cases first for both scenarios. Supersede pending rows whose fingerprint differs from the current one before any `continue`. With coursework present, skip only when cw matches fp or the newest history row is fp. Keep F18's rule for deleted items. Existing diff tests must still pass. No migration.

### F17: Canvas classifies "Final Project" and "Final Paper" as exams, which moves them onto a class meeting  [major] [correctness] [raised by: A4-04] [2+ agents: no]
- location: server/canvas/diff.ts:7-11, shared/replace-class.ts:40-53, :71-72, server/review/apply.ts:30-31
- problem: `/\b(exam|midterm|final)\b/` makes any "Final …" title an exam. Canvas imports then snap to the day's first meeting and replace that lecture. "Approve all" doesn't let the student fix the kind first.
- decision: FIX (batch B2a). It moves real due dates and hides lectures.
- plan: Write a failing classify test first: "Final Project", "Final Paper" and "Final Essay" are assignments, while "Final Exam", "Final" and "Midterm 2" are exams. Narrow the regex so "final" counts only when it's alone or followed by exam/test. Fingerprints change for those titles, which re-queues them once as changes. That's acceptable, but say so in the PR. No migration.

### F18: Deleting a Canvas item after an approved change brings it back to the Inbox  [minor] [correctness] [raised by: A4-08] [2+ agents: no]
- location: server/canvas/diff.ts:71-79, server/review/apply.ts:47-55, supabase/migrations/20261215202410_init_schema.sql:182
- problem: coursework_change rows carry coursework_id with ON DELETE CASCADE, so deleting the coursework erases the latest fingerprint from history. The next sync re-queues the item as new, which breaks the intent tested at diff.test.ts:59-62.
- decision: FIX (batch B2a). It breaks a tested product rule. It can be fixed in diff without touching the schema.
- plan: Write a failing diff.test first: approved new A, then approved change B, then the coursework is deleted and Canvas still shows B, so nothing is queued. In diffCanvas, when there's no cw and any approved history row exists for the key, skip. No migration.

### Batch B2b: correctness, review, syllabus and ICS

### F19: Approving a review item isn't atomic; a double approve or a failed status write duplicates coursework  [minor] [correctness] [raised by: A1-03, A4-07, T1-06 (apply part)] [2+ agents: yes]
- location: server/review/apply.ts:147-153
- problem: The status update after applyItem has no `status = 'pending'` guard, and its error is ignored. Two concurrent approves both insert (syllabus items have no unique key), and a failed write leaves the item pending with its coursework already inserted.
- decision: FIX (batch B2b). Duplicate coursework from a race or a partial failure.
- plan: Write a failing integration test first: two parallel decideReviews('approve') calls on one syllabus item insert exactly one coursework row. Claim the item first with `update … where status='pending' returning id`, skip it if the claim returns nothing, revert it to pending if applyItem throws, and check the final update's error. No migration.

### F20: ICS assignments due at 11:59pm spill into the next day  [minor] [correctness] [raised by: A3-01, H2-03] [2+ agents: yes]
- location: server/ics/build-ics.ts:21, :136-137, src/features/calendar/build-items.ts:107-117
- problem: Coursework is exported as the due instant plus PT15M (or the exam's length) with no clamp, so a 23:59 marker ends at 00:14 the next day. The app clamps at local day end.
- decision: FIX (batch B2b). It breaks the 11:59pm rule in CLAUDE.md for subscribed calendars.
- plan: Write a failing build-ics test first: a 23:59 assignment's end stays on the same local day. Clamp the duration at local midnight the same way buildItems does, and update the old PT15M expectation at build-ics.test.ts:87-88 to the corrected value (the expected behavior is what's being fixed). No migration.

### F21: A failed profile read silently files times in America/New_York  [minor] [correctness] [raised by: A1-06] [2+ agents: no]
- location: server/quick-add/context.ts:47-49, server/syllabus/syllabus.ts:27-32
- problem: The profile query's error is dropped and tz falls back to New York, so a transient failure writes a non-NY user's quick add or syllabus at the wrong time.
- decision: FIX (batch B2b). Wrong times are written silently.
- plan: Write a failing unit test first: when the fake profile query returns an error, loadSnapshot and processSyllabus throw instead of using NY. Check `error` in both places. No migration.

### F22: A key rotation or a bad ciphertext makes every Canvas sync a bare 500, while GET still says connected  [minor] [correctness] [raised by: A1-08] [2+ agents: no]
- location: server/canvas/client.ts:51, api/canvas-feed.ts:15-17
- problem: decrypt throws a plain Error, which becomes "Something went wrong". GET /api/canvas-feed swallows the same failure and reports connected, so the student can't tell they need to reconnect.
- decision: FIX (batch B2b). A small change that gives a clear recovery path.
- plan: Write a failing unit test first: with a bad stored ciphertext, getCanvasFeed throws an HttpError asking the user to reconnect Canvas, and GET returns connected: false. Catch the decrypt failure in getCanvasFeed. No migration.

### F23: Syllabus dates from Gemini aren't checked to be real dates or times  [minor] [correctness] [raised by: A4-10] [2+ agents: no]
- location: shared/syllabus.ts:3-4, :12-13, server/syllabus/syllabus.ts:83, shared/review.ts:34-35
- problem: The schema accepts "2026-02-30" and "24:30", and zonedToUtc rolls them over to another day, so the Inbox shows a date the syllabus never said.
- decision: FIX (batch B2b). Cheap validation at a trust boundary (model output).
- plan: Write a failing schema test first: 2026-02-30 and 24:30 are rejected, and 2026-02-28 23:59 is accepted. Add round-trip date and `HH:MM` range refines to the shared schemas. Leave the term-bounds idea out. No migration.

### Batch B2c: correctness, quick add and time

### F24: An offline quick add whose response was lost gets resent, so the item is added twice or moved twice  [major] [correctness] [raised by: A1-05, A4-01, A5-01] [2+ agents: yes]
- location: src/lib/outbox.ts:63-66, :86-96, src/lib/online.ts:29, src/features/quick-add/quick-add.tsx:158-160, :200-218, api/quick-add.ts:10-16, server/quick-add/execute.ts:43
- problem: Any TypeError, 408, 429 or 5xx response re-queues the sentence, and the request carries no id. A write the server committed but whose response was lost is applied again, and a resent "move" shifts the item a second time.
- decision: FIX (batch B2c). Three agents found it independently. It silently duplicates writes.
- plan: Write a failing integration test first: posting the same `requestId` twice writes once, and the second call returns the first result. Add a new migration for `quick_add_requests(user_id, id, result jsonb, created_at)` with a primary key on (user_id, id), RLS on auth.uid(), and explicit grants including service_role; the down migration drops it. The client sends the outbox item's id. The server claims the id before writing and returns the stored result on conflict. `requestId` is optional so old clients keep working. Migration: yes, plus down.

### F25: A quick-add event typed after 11pm lands at midnight earlier the same day  [major] [correctness] [raised by: H2-01] [2+ agents: no]
- location: server/quick-add/plan-add.ts:81-90, server/quick-add/resolve.ts:62-63
- problem: nextHour wraps with `% 24` while the date stays today, so "call mom" typed at 23:20 is filed for 00:00 that same day, 23 hours in the past.
- decision: FIX (batch B2c). Wrong day on a common path.
- plan: Write a failing planAdd test first: now = Dec 23 23:20 NY, with no date or time given, gives Dec 24 00:00. When the hour wraps and the date came from `today`, move it to the next day. No migration.

### F26: "This weekend" said on a Sunday means next weekend (rule parser)  [minor] [correctness] [raised by: H2-04] [2+ agents: no]
- location: server/quick-add/span.ts:23, :129-134
- problem: On Sunday, readSpan("no practice this weekend") returns next Saturday and Sunday instead of the weekend in progress.
- decision: FIX (batch B2c). Wrong days.
- plan: Write a failing span.test first, dated Sun 2026-12-27, expecting 2026-12-26..2026-12-27 (or 12-27..12-27, matching how the span treats past days; decide and write it down in the test). Fix the Sunday case in the weekend calculation. No migration.

### F27: zonedToUtc resolves DST gaps and overlaps the wrong way for zones east of UTC  [nit] [correctness] [raised by: A3-05] [2+ agents: no]
- location: shared/time.ts:48-63, shared/time.test.ts:19-25
- problem: Berlin 02:30 on spring-forward gives the earlier side, and on fall-back gives the second occurrence. That's the opposite of the function's documented rule, which holds only for western zones.
- decision: FIX (batch B2c). A pure function with a documented contract and cheap tests, though only non-default zones see it.
- plan: Write failing time.test cases first: Berlin 2027-03-28 02:30 gives 01:30Z, and 2027-10-31 02:30 gives 00:30Z. The existing NY cases must keep passing. Resolve gaps and overlaps with the offset in effect before the transition. No migration.

### Batch B2d: correctness, calendar and classes

### F28: Dragging an item to another day changes its time (11:59pm becomes 11:45pm)  [major] [correctness] [raised by: A3-02] [2+ agents: no]
- location: src/features/calendar/hour-grid.tsx:141-142, :151-152
- problem: The drop snaps the absolute minute and clamps it to 23:45, so moving a 23:59 deadline (or a 10:50 class) to another day silently rewrites its time.
- decision: FIX (batch B2d). It breaks the 11:59pm rule in CLAUDE.md on a core interaction.
- plan: Write the failing test first: move the snap math into a pure function in the same file. `dropMinute(top=1439, dy=0)` gives 1439, and `dropMinute(1439, +60px)` gives the snapped value. Snap the delta, not the absolute minute, and keep the original minute when the delta is 0. Add an e2e check for the drag only if it's cheap. No migration.

### F29: Changing a class's start time un-completes every past meeting  [minor] [correctness] [raised by: A3-06] [2+ agents: no]
- location: shared/completion.ts:11-12, :37-40, src/features/classes/class-form-page.tsx:338-345, server/ics/build-ics.ts:82
- problem: Completions are keyed by `classId:date:HH:MM` of the pattern start. The class form replaces patterns without re-keying them, so past meetings show as not done and the feed drops their EXDATEs.
- decision: FIX (batch B2d). An edit loses completion data the user entered.
- plan: Write the failing test first: a pure function turns old and new patterns into completion re-key updates, so the same weekday at a new start time gives an occurrence_time old→new update. The class form applies those updates (RLS client) when it saves. No migration.

### F30: "Next class" disappears after a once-a-week class's meeting has passed  [minor] [correctness] [raised by: H2-02] [2+ agents: no]
- location: src/features/classes/class-info.ts:22, :27
- problem: The loop checks i = 0..6 and skips today's meetings that have already started, so the same weekday next week (i = 7) is never reached and the classes page shows nothing until midnight.
- decision: FIX (batch B2d). A one-character bug with a cheap test.
- plan: Write a failing nextMeeting test first: a Monday-only class at Mon 15:00, with the meeting at 10:00, gives next Monday. Loop to i <= 7. No migration.

### F31: A failed meeting-time save leaves a half-made class, and saving again creates a duplicate  [minor] [correctness] [raised by: A5-04] [2+ agents: no]
- location: src/features/classes/class-form-page.tsx:226-231, :329-345
- problem: For a new class, the inserted id isn't kept, so a retry after a pattern-insert failure inserts a second class. On edit, the old-pattern delete's error is ignored and the page navigates away as if the save worked.
- decision: FIX (batch B2d). Duplicate classes or leftover patterns after a partial failure.
- plan: Write a failing e2e test first (route the patterns insert to fail once, then Save again, and expect one class), or a unit test if the save logic is extracted. Keep the new id in a ref after the first insert and check the delete's error. No migration.

### F32: The calendar's "today" goes stale when the app stays open past midnight  [minor] [correctness] [raised by: A5-09] [2+ agents: no]
- location: src/features/calendar/calendar-page.tsx:45-47, src/lib/cache.ts:159-166
- problem: `today` is computed only during render, and a refresh with unchanged data doesn't re-render, so a PWA left open overnight highlights yesterday.
- decision: FIX (batch B2d). The wrong day is shown in the main screen.
- plan: Write a failing e2e test first: with Playwright's clock, cross midnight while the page is open and expect the today marker to move. Keep `today` in state and refresh it on visibilitychange and with a timer to the next local midnight. No migration.

### F33: Deleting a class or replacing its syllabus leaves the PDF in storage forever  [minor] [correctness] [raised by: A2-05, S1-04 (drafts part)] [2+ agents: yes]
- location: src/features/classes/class-form-page.tsx:99-100, :353-359, src/features/classes/syllabus-upload.tsx:24-27, src/features/semesters/semester-page.tsx:57-63
- problem: Class remove() deletes only the row (the semester delete also removes files), and a re-upload repoints syllabus_path without removing the old object.
- decision: FIX (batch B2d). Storage leaks on the free tier. Mirror the existing semester code.
- plan: Write a failing e2e or integration check first: after deleting a class or re-uploading, the old object is gone from `syllabi`. Remove the object in remove() and after a successful save that changes syllabus_path. Leave abandoned drafts out. No migration.

### F34: A one-day event on a DST day isn't treated as all-day (elapsed-ms check)  [nit] [correctness] [raised by: A3-07] [2+ agents: no]
- location: src/features/calendar/hour-grid.tsx:19, src/features/calendar/list-view.tsx:8, src/features/calendar/item-popup.tsx:76
- problem: Three copies of `end - start >= 86_400_000` fail for a 23-hour midnight-to-midnight event on spring-forward day, so it's drawn as a full-height timed block reading "12am – 12am".
- decision: FIX (batch B2d). A DST bug, and the fix merges three checks into one.
- plan: Write a failing unit test first: a shared `isAllDay(start, end, tz)` returns true for NY 2027-03-14 00:00 to 03-15 00:00. It compares local dates and times. Replace the three checks. No migration.

### Batch B2e: correctness, app shell and sheets

### F35: An app update reloads a hidden tab even when a form has unsaved input  [minor] [correctness] [raised by: A5-02] [2+ agents: no]
- location: src/app/auto-update.ts:7-11, :20-22
- problem: `apply()` reloads whenever the page is hidden, whatever busy() says, so switching apps mid-form on an iPhone while a deploy is waiting loses the input.
- decision: FIX (batch B2e). Data loss. The intended reload-on-hide still happens when nothing is unsaved.
- plan: Write a failing unit test first (mock registerSW, document and hasUnsavedChanges): hidden plus unsaved changes means no reload. Require `!hasUnsavedChanges()` even when the page is hidden. No migration.

### F36: Browser Back skips the "Leave without saving?" check, and Cancel is a dead end in a fresh tab  [minor] [correctness] [raised by: A5-06] [2+ agents: no]
- location: src/lib/router.tsx:4-7, :45-50, src/features/events/event-form-page.tsx:125, src/features/coursework/coursework-form-page.tsx:157, src/features/classes/class-form-page.tsx:195, src/app/app.tsx:163
- problem: popstate never consults leaveGuard, so Back drops a dirty form. Cancel is `history.back()`, which does nothing when the form is the first history entry, and on a phone the hidden tab bar leaves no way out.
- decision: FIX (batch B2e). Data loss and a stuck screen.
- plan: Write failing e2e tests first: Back on a dirty form asks before leaving, and Cancel on a deep-linked form goes to the calendar. On popstate with a refused guard, push the form URL back. Cancel navigates to `/` when there's no in-app history. No migration.

### F37: Sheets can't be closed with Escape  [minor] [correctness] [raised by: A5-07] [2+ agents: no]
- location: src/components/modal.tsx:49-62
- problem: The modal's key handler returns on anything but Tab, so keyboard users on a laptop can't dismiss a sheet.
- decision: FIX (batch B2e). A basic accessibility bug with a one-line fix.
- plan: Write a failing e2e test first: open an item popup, press Escape, and it closes. Call onClose on Escape in onKey. No migration.

### F38: A session that ends by itself silently deletes queued offline quick adds  [minor] [correctness] [raised by: A5-08] [2+ agents: no]
- location: src/lib/sign-out.ts:19-22, src/lib/outbox.ts:55-60
- problem: Any SIGNED_OUT event, including a revoked refresh token, runs clearOutbox() with no prompt. The outbox is already filtered by owner, so keeping it is safe.
- decision: FIX (batch B2e). Silent loss of typed input.
- plan: Write a failing unit test first: a SIGNED_OUT event that doesn't come from signOut() keeps the outbox and clears the cache. Clear the outbox only in the explicit signOut() path. No migration.

### F39: Scratch-pad autosaves can reach the server out of order and keep older text  [minor] [correctness] [raised by: A5-10] [2+ agents: no]
- location: src/features/scratch-pad/scratch-pad.tsx:22-29, :41, src/lib/use-profile.ts:57-88
- problem: Each debounce, and close(), fires its own PATCH with no ordering, so a slow earlier save can overwrite a newer one.
- decision: FIX (batch B2e). Typed text can be lost. The fix is local to the scratch pad.
- plan: Write a failing unit test first, if the save chain is extracted: two saves resolving in reverse order still leave the last text. Chain the scratch-pad saves on one promise. No migration.

### F40: An interrupted swipe on an Inbox card still approves or rejects it  [nit] [correctness] [raised by: A5-11] [2+ agents: no]
- location: src/features/review/review-page.tsx:172-179
- problem: `onTouchCancel={onTouchEnd}` decides the card when the system cancels the touch past the threshold.
- decision: FIX (batch B2e). A one-line fix for an unintended decision.
- plan: Write a failing e2e or unit test first, if a touch-cancel can be dispatched: a cancel resets the card without deciding it. Give touchcancel its own reset handler. No migration.

### Batch B2f: correctness, repo guardrails

### F41: Nothing enforces the `.js` import rule that once crashed every production endpoint  [major] [test-gap] [raised by: A6-01] [2+ agents: no]
- location: eslint.config.js:6-34, tsconfig.json:6, :10, shared/quick-add.test.ts:2
- problem: A relative import without `.js` in api/, server/ or shared/ passes typecheck, lint and tests, and crashes in production. One already exists in a test file.
- decision: FIX (batch B2f). A known production-outage class with no guard.
- plan: Write the failing check first: a vitest test (or an ESLint `no-restricted-imports` regex scoped to those folders) that fails on any relative import there not ending in `.js`. It fails today on shared/quick-add.test.ts:2. Then fix that import. Don't touch check.sh. No migration.

### F42: scripts/ isn't typechecked  [nit] [test-gap] [raised by: A6-11] [2+ agents: no]
- location: tsconfig.json:19, package.json:9
- problem: scripts/eval-quick-add.ts and three scripts/*.test.ts files use server types but are never typechecked, so they rot silently.
- decision: FIX (batch B2f). A cheap config change.
- plan: Add `scripts` to tsconfig include, then fix whatever type errors appear, without changing behavior. `tsc --noEmit` must pass. If the errors run past about 50 lines, drop this item and say so. No migration.

### Batch B3-quick-add: refactors, behavior unchanged

### F43: Dead exports and a zod schema used only for its type (findDone, colorChoices, quickAddParseSchema)  [minor] [simplification] [raised by: T1-03, A1-11] [2+ agents: yes]
- location: server/quick-add/plan-done.ts:321-339, server/quick-add/learned-defaults.ts:5-6, :21-40, shared/quick-add.ts:6-29
- problem: findDone and colorChoices have no production caller, and quickAddParseSchema is used only in `z.infer`. About 45 lines of dead code.
- decision: FIX (batch B3-quick-add). Pure deletion.
- plan: Delete findDone and colorChoices, along with colorChoices' own cases in learned-defaults.test.ts, which test only the deleted code. Replace the schema with a plain type. Every other existing test must pass unmodified. No migration.

### F44: Date-label and clip helpers are copied across server/quick-add  [nit] [simplification] [raised by: T1-09, U1-02, U1-03] [2+ agents: yes]
- location: server/quick-add/context.ts:27, :93, :96, :104, server/quick-add/plan-add.ts:30, server/quick-add/plan-done.ts:300, :346-351, server/quick-add/parse-rule.ts:181, server/quick-add/quick-add.ts:15, :20, server/quick-add/summary.ts:6, :11
- problem: Three identical short-date helpers, a fifth copy of the Intl expression, a duplicated DAYS list, and `clip` and `LINE` pasted into two files.
- decision: FIX (batch B3-quick-add). Removes duplication with no behavior change.
- plan: Keep one monthDay/shortDay and one clip in server/quick-add and import them, with `.js` endings. context.ts:104 uses spanLabel. Leave the two different `oneLine`s alone. Don't move format.ts to shared/ in this batch. Existing tests must pass unmodified. No migration.

### F45: The done path carries a "two readings" model that production never feeds  [minor] [simplification] [raised by: T1-02] [2+ agents: no]
- location: server/quick-add/plan-done.ts:22-23, :79, :270-293, :361, server/quick-add/resolve.ts:43, :79, :148, :238
- problem: Every caller passes `parsed, parsed`, so `sameParse` is always true and `altTitle` always undefined, and `parsed.classId` is never set on done paths.
- decision: FIX (batch B3-quick-add). Removes a concept with no behavior change.
- plan: Drop the second reading from prepareDone/planDone, and keep `rule` where planAdd still reads `rule.location` (plan-add.ts:64). Existing tests must pass unmodified, except the one Gemini-slip test at plan-done.test.ts:136-143, which tests only the removed input. Remove it and say so in the PR. No migration.

### F46: Quick-add control flow branches on the wording of user-facing messages  [minor] [simplification] [raised by: T1-04] [2+ agents: no]
- location: server/quick-add/resolve.ts:45, :159-161, server/quick-add/quick-add.ts:41, :52, server/http.ts:11-15
- problem: Logic checks `startsWith('Couldn’t find')`, `includes('?')`, `=== UNCLEAR_MESSAGE` and a regex on notes, so rewording a message changes behavior.
- decision: FIX (batch B3-quick-add). Same behavior with a sturdier contract. Messages stay byte-identical.
- plan: Add an optional `code` to HttpError and branch on it. The message text doesn't change. Existing tests must pass unmodified (they assert messages, which stay the same). No migration.

### F47: Server-side fallbacks for fields that are always set  [nit] [simplification] [raised by: T1-14] [2+ agents: no]
- location: server/quick-add/plan-done.ts:27, :94, :159, :231, :404, :422
- problem: prepareDone always sets allClasses, so the optional type and its `??` fallbacks can't trigger.
- decision: FIX (batch B3-quick-add), server part only. Leave the client `??` guards in quick-add.tsx:61-63, because a cached PWA can be a different version from the server.
- plan: Make allClasses required and drop the fallbacks. Existing tests must pass unmodified. No migration.

### Batch B3-shared: refactors, behavior unchanged

### F48: Coursework kinds, labels and isTest are redefined in about ten places  [nit] [simplification] [raised by: T1-08, U1-05 (isTest part)] [2+ agents: yes]
- location: shared/review.ts:8, :12, shared/quick-add.ts:5, shared/replace-class.ts:9, src/features/coursework/coursework-form-page.tsx:16-21, src/features/calendar/item-popup.tsx:15, src/features/classes/class-page.tsx:25, src/features/classes/coursework-sheet.tsx:13, src/features/review/review-page.tsx:29
- problem: The kinds list, its label map and isTest are copied across shared and feature files.
- decision: FIX (batch B3-shared). Removes duplication. Keep both default-time tables (quick add and syllabus differ on purpose for quizzes) and the deliberate subsets (list-view without exam, shared/syllabus.ts).
- plan: Export the kinds, labels and isTest once from shared and import them everywhere else. Existing tests must pass unmodified. No migration.

### F49: Small helpers copied between files (wait, pad, hhmm, spring)  [nit] [simplification] [raised by: U1-05] [2+ agents: no]
- location: src/features/review/leave.ts:6, src/features/review/review-page.tsx:37, server/quick-add/parse-rule.ts:193, server/syllabus/extract-rule.ts:9, shared/time.ts:39, src/features/calendar/hour-grid.tsx:16, src/lib/format.ts:40, src/features/quick-add/fab-morph.ts:40-43, src/lib/spring.ts:8-9
- problem: wait×2, pad×3 and a duplicate hhmm are identical, and fab-morph re-implements spring.ts's formula with t in ms.
- decision: FIX (batch B3-shared). Removes duplication with no behavior change.
- plan: Import the existing shared/time pad and the spring.ts function (convert ms to s at the call site), and keep one wait. Existing tests must pass unmodified. No migration.

### Batch B3-ui: refactors, behavior unchanged

### F50: The reduced-motion query is hand-written in 10 places, and useDataChanged re-implements onDataChanged  [nit] [simplification] [raised by: T1-15, U1-04] [2+ agents: yes]
- location: src/components/modal.tsx:11, src/features/calendar/item-popup.tsx:35, src/features/calendar/turn.ts:47, :51, src/features/classes/class-form-page.tsx:181, src/features/quick-add/fab-morph.ts:60, src/features/quick-add/voice-line.tsx:13, src/features/review/leave.ts:4, src/lib/erase.ts:5, src/lib/land.ts:1, src/lib/settle.ts:3, src/lib/data-events.ts:17-22
- problem: The same matchMedia string is repeated, and useDataChanged duplicates onDataChanged's subscribe logic.
- decision: FIX (batch B3-ui). Removes duplication with no behavior change.
- plan: Add one `reducedMotion()` in src/lib that keeps turn.ts's `typeof matchMedia` guard, because turn.test runs in node. Make useDataChanged `useEffect(() => onDataChanged(cb), [cb])`. Existing tests must pass unmodified. No migration.

### F51: Three form pages repeat the same save, delete and error scaffolding  [minor] [simplification] [raised by: T1-10] [2+ agents: no]
- location: src/features/events/event-form-page.tsx:66-170, src/features/coursework/coursework-form-page.tsx:82-209, src/features/classes/class-form-page.tsx:193-362
- problem: fail() (flushSync, focus, scroll), remove() (confirm, delete, notify, allowLeave, navigate), the form bar and the error/Squiggle guard are copied three times.
- decision: FIX (batch B3-ui). Saves about 25-30 net lines with no behavior change. Do it after F31 and F36, which touch the same files.
- plan: Add one small hook plus a FormBar, with options for the class form's `pattern` focus and its `reading` Cancel branch. Existing unit and e2e tests must pass unmodified. No migration.

### Batch B4: deslop

### F52: Stale comments describe the test-only quick-add `preview` mode as an app feature  [nit] [deslop] [raised by: U1-01, T1-11] [2+ agents: yes]
- location: shared/quick-add.ts:31, :35, :61, api/quick-add.ts:8, :14
- problem: The comments say preview keeps "typing from spending Gemini quota" and mention "the real (non-preview) request", but the app no longer sends preview.
- decision: FIX (batch B4), comments only. Skip removing preview mode itself: about 20 integration tests would need rewriting, and since zod strips unknown keys, a stray `preview: true` would start writing.
- plan: Reword or remove the stale comments. Existing tests must pass unmodified. No migration.

### F53: Long comments narrate behavior the code already shows  [minor] [deslop] [raised by: U1-12] [2+ agents: no]
- location: src/components/sketch-keyboard/sketch-keyboard.tsx:73-84, src/features/quick-add/fab-morph.ts:1-14, src/features/classes/class-form-page.tsx:20-24, src/lib/cache.ts:6-17, src/lib/erase.ts:78-85, tests/e2e/core.spec.ts
- problem: Multi-line blocks restate the code. About 60 lines can go.
- decision: FIX (batch B4). Comment-only change.
- plan: Cut each block to one line of why, keeping the real constraints: which Pattern fields are UI-only, that typing writes to the DOM without React renders, what makes a cache entry stale, and the status-bar sampling in fab-morph. Existing tests must pass unmodified. No migration.

### F54: Dead CSS custom properties kept as "old names"  [nit] [deslop] [raised by: U1-06] [2+ agents: no]
- location: src/app/styles.css:50-52
- problem: Nothing reads `--highlight` or `--on-highlight`.
- decision: FIX (batch B4). Dead code.
- plan: Delete them. Existing tests and screenshots must be unchanged. No migration.

### F55: Agent ownership tags left in the CSS section banners  [nit] [deslop] [raised by: U1-07] [2+ agents: no]
- location: src/app/styles.css:297, 401, 438, 593, 714, 1020, 1236, 1353, 1481, 1519
- problem: The banners carry "(owner: …)" and "(shared: orchestrator)" from the agents that built the file.
- decision: FIX (batch B4). Comment-only change.
- plan: Strip the parentheticals and keep the banners. No test change. No migration.

### F56: Comments narrate change history  [nit] [deslop] [raised by: U1-08] [2+ agents: no]
- location: src/app/styles.css:717, 865, 1028, src/features/calendar/calendar-page.tsx:43
- problem: These comments describe what used to be there rather than the current code.
- decision: FIX (batch B4). Comment-only change.
- plan: Delete :717 and calendar-page.tsx:43. Turn :865 into one line above line 864 about the flow-root margin. Keep the 20+26+18 sum at :1028. No migration.

### F57: The eslint config cites a CLAUDE.md rule that no longer exists  [nit] [deslop] [raised by: U1-09] [2+ agents: no]
- location: eslint.config.js:27
- problem: The comment points at a removed CLAUDE.md rule, and the rule's own message already says what it does.
- decision: FIX (batch B4). Comment-only change.
- plan: Delete the comment. Lint must pass unchanged. No migration.

### F58: Two stacked JSDoc blocks on one function, so editors show only the second  [nit] [deslop] [raised by: U1-10] [2+ agents: no]
- location: server/review/apply.ts:40-41, src/features/calendar/actions.ts:31-32
- problem: TypeScript drops the first block's text on hover.
- decision: FIX (batch B4). Comment-only change.
- plan: Merge each pair into one block. No migration.

### F59: Banner and label comments restate the code  [nit] [deslop] [raised by: U1-11] [2+ agents: no]
- location: src/components/sketch-keyboard/keyboard-words.ts:2, 33, 77, 101, 142, 247, 277, 404, server/quick-add/plan-done.ts:104, 164, src/components/sketch-keyboard/sketch-keyboard.tsx:191, 445
- problem: The labels repeat what the code says.
- decision: FIX (batch B4). Comment-only change. Keep src/lib/online.ts:48: it's the only thing in an empty catch, and removing it fails lint (`no-empty`).
- plan: Delete the listed comments. Lint and tests must pass unchanged. No migration.

### F60: docs/development.md has drifted from CLAUDE.md (setup steps)  [nit] [deslop] [raised by: U1-13] [2+ agents: no]
- location: docs/development.md:7-10, :42-49, CLAUDE.md:9, :12
- problem: Setup says "Node" and `npm install` where CLAUDE.md says Node 22 and `npm ci`, and a "To do" section sits in a doc.
- decision: FIX (batch B4), the setup drift only. Moving the "To do" item (push not on in production) to a GitHub issue is the user's call, so leave that section and mention it in the PR.
- plan: Align the setup lines with CLAUDE.md. Docs only, no test. No migration.

### F61: Seeded class ids and an e2e locator helper are repeated across specs  [nit] [deslop] [raised by: U1-14] [2+ agents: no]
- location: tests/e2e/core.spec.ts:266, 303-304, 592, 608, 634, 638, tests/e2e/screenshots.spec.ts:14-15, tests/e2e/helpers.ts:4
- problem: Seed ids and the `item` helper are copied between specs.
- decision: FIX (batch B4). Test-only deduplication.
- plan: Export the ids and `item(page, text)` from tests/e2e/helpers.ts. The e2e specs must keep passing with the same assertions. No migration.

## SKIP

### F62: Realtime sends every user's DELETE events to every signed-in client, and each one triggers a refetch  [minor] [security] [raised by: A2-01, H1-02] [2+ agents: yes]
- location: src/app/use-app-sync.ts:32-39, supabase/migrations/20261217063749_realtime_publication.sql:1-10
- problem: The client subscribes to every public-schema change with no filter. Supabase Realtime sends primary-key-only DELETE events without applying RLS, which leaks row UUIDs and activity timing, and every event makes every client refetch.
- decision: SKIP. No row data leaks, and the RLS-on-delete behavior is outside-system and unverified here. A real fix either drops live delete sync (a behavior change) or moves to per-user broadcast triggers (a redesign). Open an issue.

### F63: The ICS feed uses TZID without a VTIMEZONE component  [minor] [correctness] [raised by: A1-07, A3-03] [2+ agents: yes]
- location: server/ics/build-ics.ts:67-70, :94, :97, :119, :121
- problem: RFC 5545 requires a VTIMEZONE for each TZID used. The feed sends only X-WR-TIMEZONE.
- decision: SKIP. Google and Apple, the main targets, resolve IANA names, and any client misbehavior is unverified. A correct VTIMEZONE needs DST transitions generated from Intl or a new dependency, so the fix would be speculative and sizable.

### F64: Nothing limits Gemini-backed or fetch-triggering endpoints per user  [minor] [security] [raised by: A1-09, S1-03] [2+ agents: yes]
- location: api/quick-add.ts:11-16, api/syllabus.ts:8-11, api/syllabus-draft.ts:7-10, api/canvas-sync.ts:14-18, server/gemini.ts:29-31
- problem: With open sign-ups, one account can use up the shared free Gemini quota.
- decision: SKIP. Running out of quota degrades gracefully to the rule parser, and a quota system is a new feature that needs a schema. Revisit if abuse shows up. Open an issue.

### F65: The phone keyboard can't type accents, emoji or common URL characters, and there's no system-keyboard fallback  [major] [other] [raised by: A5-05] [2+ agents: no]
- location: src/components/sketch-keyboard/sketch-keyboard.tsx:9-10, src/app/phone-keyboard.tsx:8, :27-31, src/features/events/event-form-page.tsx:162
- problem: On phones every text field uses the sketch keyboard, which lacks `= _ % + ~`, accents and emoji, so some links and names can't be typed.
- decision: SKIP for this branch. Real and worth doing, but each fix (a symbols page, an accent popup, or the system keyboard for URL and name fields) is a product and look decision for the design workflow, not a refactor. Open an issue now.

### F66: Two separate mark-done engines compute the same thing  [minor] [simplification] [raised by: T1-01] [2+ agents: no]
- location: server/quick-add/plan-done.ts:359-427, server/quick-add/resolve.ts:191-259
- problem: The engines have drifted on past-meeting rules, windows and messages.
- decision: SKIP. Merging them changes behavior (past-meeting rule, window, wording), so it's not a refactor, and only about 45 lines are removable. Treat it as a deliberate behavior change later.

### F67: CourseworkSheet hand-copies ItemPopup's coursework branch  [minor] [simplification] [raised by: T1-05] [2+ agents: no]
- location: src/features/classes/coursework-sheet.tsx:13-75, src/features/calendar/item-popup.tsx:15-150
- problem: The two sheets duplicate about 50 lines.
- decision: SKIP. Not behavior-neutral (strike animation, Undo add, error text, "when" line), and it would move calendar internals across feature lines. Do it as a deliberate change.

### F68: Review-item payloads are untyped JSON at every hop  [minor] [other] [raised by: T1-07] [2+ agents: no]
- location: server/review/apply.ts:16, 43, 94, server/syllabus/syllabus.ts:59, 82, src/features/review/review-page.tsx:22-67, shared/review.ts:6-20
- problem: Payloads are cast with `as` at each step.
- decision: SKIP. It adds code, fixes no bug and changes no behavior. Taste.

### F69: The "add first, drop later" migration rule isn't checked, and migration #19 broke it  [minor] [correctness] [raised by: A6-03] [2+ agents: no]
- location: supabase/migrations/20261218205005_class_completion_per_meeting.sql:18-19, scripts/migrate-production.mjs:9-16
- problem: That migration's check constraint broke old clients until they reloaded.
- decision: SKIP. The breakage is historical and already shipped. Enforcing the rule needs a CI job that runs old code against the new schema, which is a large new harness.

### F70: E2E never runs WebKit, though the iPhone PWA is the main target  [minor] [test-gap] [raised by: A6-04] [2+ agents: no]
- location: playwright.config.ts:35-41, package.json:14, .github/workflows/ci.yml:43-44
- problem: Every project runs Chromium only.
- decision: SKIP. Not cheap: it roughly doubles e2e time and will surface WebKit failures to triage, and Linux WebKit only partly stands in for iOS. Do it as its own task or issue.

### F71: Timing-based animation assertions can flake on slow CI  [minor] [test-gap] [raised by: A6-09] [2+ agents: no]
- location: tests/e2e/core.spec.ts:73-77, :974-979, playwright.config.ts:22
- problem: A backdrop alpha sampled 100 ms after the click could flake.
- decision: SKIP. No flake has been observed, and the "can't fail" half was rejected. Revisit if CI flakes.

### F72: Re-uploading or revising a syllabus re-queues items already on the calendar  [minor] [correctness] [raised by: A4-09] [2+ agents: no]
- location: server/syllabus/syllabus.ts:14-17, :49-55, :80
- problem: The dedup key is the exact kind, date and title, so a reworded or moved item comes back to the Inbox unflagged.
- decision: SKIP. Imports go to the Inbox for review by design, so the student sees the item and rejects it. Flagging duplicates against manual coursework is a fuzzy-matching feature, and the Gemini rewording part is unverified.

### F73: No CSP or security headers, and withScheme lets `javascript://` through  [nit] [security] [raised by: S1-07] [2+ agents: no]
- location: vercel.json:1-5, src/features/events/with-scheme.ts:2
- problem: There are no security headers, and the link scheme check accepts any scheme.
- decision: SKIP. React 19 already replaces javascript: hrefs (verified in react-dom). Narrowing withScheme would break app links like `zoommtg://`. Headers and CSP need tuning and checking against production, which this branch can't do.

### F74: Review failures show raw Postgres messages in the UI  [nit] [other] [raised by: A1-12] [2+ agents: no]
- location: server/review/apply.ts:131, :155, src/features/review/review-page.tsx:272, :291
- problem: The Inbox shows `err.message` as-is.
- decision: SKIP. Only the user's own data appears and nothing leaks. It's a wording change.

### F75: Keyboard "on …" weekday suggestions use the device's zone  [nit] [correctness] [raised by: A3-08] [2+ agents: no]
- location: src/components/sketch-keyboard/keyboard-words.ts:415
- problem: `new Date().getDay()` uses the device's zone, not the profile's.
- decision: SKIP. It only changes which three suggestion chips show near midnight when the two zones differ, and passing tz into the keyboard costs more than it fixes.

### F76: migrate-production pushes whatever migrations the build has when VERCEL_ENV is production  [nit] [security] [raised by: A6-08] [2+ agents: no]
- location: scripts/migrate-production.mjs:9-16
- problem: The only gate is the env var.
- decision: SKIP. Anyone who can run a production deploy already ships code holding the service-role key, so the gate adds little.

### F77: check.sh skips the comment check that CI runs  [nit] [other] [raised by: A6-12] [2+ agents: no]
- location: scripts/check.sh:13-16, .github/workflows/ci.yml:28-29
- problem: A local `npm run check` passes when CI's new-comments step fails.
- decision: SKIP. Blocked: user must do it. scripts/check.sh is on the agent's edit deny list. The user can add `node scripts/new-comments.mjs` to check.sh.

### F78: Actions with write tokens are pinned by tag, not commit SHA  [nit] [security] [raised by: A6-13] [2+ agents: no]
- location: .github/workflows/strip-claude-credit.yml:9-19, .github/workflows/ci.yml:26-60
- problem: `@v7` tags can be moved upstream.
- decision: SKIP. They're all first-party `actions/*`, fork PRs get read-only tokens, and SHA pins add update churn. Taste.

### F79: Canvas or syllabus text in the quick-add snapshot can steer Gemini  [nit] [security] [raised by: S1-06] [2+ agents: no]
- location: server/quick-add/context.ts:93, :133, server/quick-add/parse-gemini.ts:229-233
- problem: Approved titles go into the prompt as plain text.
- decision: SKIP. Speculative: titles are cut to 80 characters, the attacker has to be the instructor, only the student's own rows are reachable, and quick adds can be undone.

### F80: Oversized files with a clean split line  [nit] [other] [raised by: T1-12] [2+ agents: no]
- location: src/components/sketch-keyboard/sketch-keyboard.tsx:204-736, tests/e2e/core.spec.ts, src/app/styles.css
- problem: Three files run long (530-line keyboard engine, 1238-line spec, 1800-line CSS).
- decision: SKIP. Large moves with a small payoff, and they would conflict with every other batch.

### F81: RecurringClass uses `patterns`, while queries return `class_patterns`  [nit] [simplification] [raised by: T1-13] [2+ agents: no]
- location: shared/recurrence.ts:52, plus 7 adapters
- problem: Seven call sites adapt between the two names.
- decision: SKIP. The rename touches 22 test files for a small gain.

### F82: `PAST` is defined twice, and plan-done's copy lacks wasn't/weren't  [nit] [correctness] [raised by: V4 side note] [2+ agents: no]
- location: server/quick-add/plan-done.ts:63, server/quick-add/parse-rule.ts:143
- problem: The two regexes have drifted. "wasn't" doesn't match plan-done's `\bwas\b`.
- decision: SKIP for now. No finder raised it and no failing sentence shows a wrong result. Sharing one regex would change done-path behavior. Look at it during B3-quick-add, and fix it only with a failing sentence test.
