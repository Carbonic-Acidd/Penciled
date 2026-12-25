## B1a — fix(security): harden push, canvas feed and syllabus uploads
- done: F01 sign-out deletes this device's push_subscriptions row (while the session is valid), unsubscribes, and clears the kept-words key; capped at 3 s and errors ignored so offline or a failed delete never blocks sign-out; the SIGNED_OUT listener does the same. Test: src/lib/sign-out.test.ts "drops this device's push subscription while still signed in, and forgets kept words", "still signs out when the delete fails or never answers".
- done: F02 sender skips and deletes endpoints that aren't https on FCM, Apple, Mozilla or WNS hosts, and passes a 10 s socket timeout; a NOT VALID check constraint enforces the same pattern on new rows. Tests: server/push/sender.test.ts "skips and removes endpoints that are not https on a known push service", "sends the message to every subscribed device" (timeout); tests/integration/rls.test.ts "push_subscriptions: refuses an endpoint that is not https on a known push service".
- done: F03 fetchFeed resolves the host and refuses private, loopback, link-local, CGNAT and ULA addresses before fetching, and streams the body with a 5 MB cap; https and no-redirect rules kept. Tests: server/canvas/feed.test.ts "fetchFeed > refuses a host that resolves to %s", "refuses a feed over 5 MB", "reads a feed from a public host".
- done: F04 syllabi bucket limited to application/pdf and 10 MB; processSyllabus and draftClass refuse a stored file over 10 MB (413) before Gemini. Tests: tests/integration/rls.test.ts "storage: syllabi takes only PDFs up to 10 MB"; server/syllabus/syllabus.test.ts "a stored syllabus over 10 MB" (both cases). The RLS suite's fixtures now use a real push host and PDF uploads, so its isolation checks still test RLS and not the new limits.
- done: F05 .gitignore ignores .env.*, keeps .env.example, and ignores .vercel/ (checked with git check-ignore).
- done: F06 set_updated_at gets search_path = '' (migration); checked by psql that the trigger still bumps updated_at; existing tests unchanged.
- done: F07 decrypt pins authTagLength 16. Test: server/crypto.test.ts "rejects a truncated auth tag".
- dropped: none
- migrations: supabase/migrations/20261224191336_security_hardening.sql / supabase/rollbacks/20261224191336_security_hardening.down.sql (down applied and checked after a reset: constraint gone, bucket limits null, proconfig cleared)
- suite: dbreset rc=0 33s, typecheck rc=0 20s, lint rc=0 19s, unit_integration rc=0 89s, build rc=0 9s, e2e rc=1 385s, dbreset_after rc=0 30s
  - e2e: 66 passed, 1 failed: [mobile] core.spec.ts:318 "phone popups close by swiping their top down". This failure predates the batch: with sign-out.ts and keyboard-words.ts set back to HEAD (the only client files this batch touches), the same test failed 2 of 5 on mobile. An earlier run flaked once on the mobile coursework form test, which then passed 6 of 6.

## B1b — test(security): pin cron, feed, outbox and push user filters
- done: F08 the cron's correct-secret path now has a test (syncAllUsers mocked); the refusal cases were already covered and fail when the guard is reduced to a length check. Tests: tests/integration/api-endpoints.test.ts "the cron syncs every user with the right secret", "the cron refuses a missing or wrong secret".
- done: F09 POST stores the feed link as ciphertext that decrypts to the link and doesn't contain it, and GET returns exactly connected/hint/usingFixtures (fetchFeed mocked). Fails if the link is stored plain or GET returns it. Test: tests/integration/api-endpoints.test.ts "Canvas feed: a saved link is stored encrypted, and GET never returns it".
- done: F10 the outbox owner filter is now the exported pure ownedBy(), used by stored() (no behavior change). Test: src/lib/outbox.test.ts "loads only the signed-in user’s adds from the device, oldest first".
- done: F11 the existing endpoint test was masked by RLS (removing decideReviews' user_id filter still passed), so it now also calls decideReviews with the service client as the other user; fails without the filter. Test: tests/integration/api-endpoints.test.ts "review: B cannot approve, reject or undo A’s review items".
- done: F12 the sender's fake DB applies each eq filter to rows that include another user's devices; dropping user_id from the select or the delete fails all three sender tests. Test: server/push/sender.test.ts.
- dropped: none
- migrations: none
- suite: dbreset rc=0 34s, typecheck rc=0 17s, lint rc=0 19s, unit_integration rc=0 81s, build rc=0 8s, e2e rc=0 426s, dbreset_after rc=0 27s

## B2f — chore(repo): lint the .js import rule and typecheck scripts
- done: F41 no-restricted-imports rule in eslint.config.js for api/ server/ shared/ flags relative imports without .js (red: lint fails on `./http` in server/auth.ts; fixed the one existing offender shared/quick-add.test.ts:2); F42 "scripts" in tsconfig include, typechecks clean (red: a temporary TS2322 in scripts/eval-quick-add.ts failed typecheck).
- dropped: none
- red check: lane2 confirmed lint passes on the batch and fails with a `.js` removed from server/auth.ts
- migrations: none
- lane suite (lane2): typecheck 0, lint 0, vitest 68 files / 1257 tests passed, build 0; e2e smoke.spec.ts on mobile: first run after a cold dev server timed out waiting for the quick-add toast, repeats 2-4 passed (3/4, twice). The batch changes only lint config, tsconfig include and one test import, nothing that runs in the app, so the lead landed it and logged the cold-start timeout as an environment flake.

## B2b — fix(review): approve once, real syllabus dates, ics ends by midnight
- done: F19 approve claims each item (pending->approved guarded update) before applying, reverts to pending on failure, undo-payload write error checked. Tests: tests/integration/syllabus.test.ts "two approves of one item at once put it on the calendar once" and "an approve that fails to write leaves the item pending and adds nothing" (guards the revert; passes on old code too). F20 ICS coursework clamped to local midnight. Test: server/ics/build-ics.test.ts "coursework ends by local midnight; an earlier marker stays 15 minutes" (the existing "due items are short events…" expectation changed from PT15M to PT1M as part of the fix). F21 profile read errors throw instead of defaulting to New York. Tests: server/quick-add/context.test.ts "throws when the profile read fails…" and server/syllabus/syllabus.test.ts "a syllabus upload whose profile read fails…". F23 syllabus dates and times validated as real (z.iso.date / z.iso.time). Test: shared/syllabus.test.ts "syllabusExtractionSchema".
- dropped: none (F22 moved to B2a). Remaining gap: reject and undo have no status guard, so a reject racing an approve can mark an approved item rejected.
- red check: red without the fix: "two approves of one item at once…" (2 rows, expected 1), "coursework ends by local midnight…", "due items are short events…", loadSnapshot "throws when the profile read fails…", syllabus upload "throws instead of filing its dates in New York", syllabusExtractionSchema "refuses dates and times that do not exist…". Not red: "an approve that fails to write leaves the item pending…" (expected, it guards the revert).
- migrations: none
- lane suite: typecheck rc=0 15s, lint rc=0 22s, vitest 68 files / 1264 tests passed (71s), build rc=0 11s, e2e core.spec.ts 53 passed, 2 skipped, 1 failed; smoke.spec.ts failed once, then 4/4 alone (load flake).
  - The core failure was [mobile] core.spec.ts:104 "add, edit, complete and delete an item": the quick-add toast never shows. It fails only on the first run after the e2e server starts (alone with --repeat-each=4, 3/4 both times, repeat 1 failing). With the five fix files set back to tip f90b47a, it fails the same way (repeat 1 failed, 3/4). The batch didn't cause it, but it doesn't meet the 4/4 rule. The smoke failure was the same first quick-add toast.

## B1a fixup — review Act on items
- done: sign-out turns push off with allSettled on the delete and the unsubscribe; 10MB syllabus limit also checked in the browser (new e2e); BOM-safe feed decoding; streaming size test; mid-read timeout returns 400; more private IP ranges blocked. Lane: red for the right reasons, 1270 tests, e2e auth 6, offline 2, core 55 + 1 pre-existing swipe flake.

## B2c — fix(quick-add): send each add once and fix late-night dates
- done: F27 zonedToUtc uses offsets a day before/after (east-of-UTC gaps/overlaps resolve to the pre-change offset; NY unchanged); F25 untimed event typed after 11pm defaults to midnight tomorrow; F26 "this weekend" on Sunday = the weekend in progress; F24 quick_add_requests (user_id,id) table with RLS own_rows + grants (anon revoked), optional requestId through api/quick-add.ts for session and token paths, claim-before-write with stored result replay, 503 while a claim is <2 min old, stale claim taken over by one conditional update, cleanup of rows >7 days; outbox sends requestId: q.id and retries by itself 10s after a 503/5xx (fixup)
- dropped: none
- red check: integration "writes a resent request once and answers it with the first result" (token + session), e2e offline "a quick add whose answer was lost on the way goes in once when it is sent again", unit shared/time.test.ts "zones east of UTC" (2), fixup unit outbox.test.ts "a struggling server: tries again by itself 10s later" / not red: fixup integration "answers 503 and writes nothing…", "takes over a request whose first send died…", "a request refused as unclear can be sent again…" (pass on f322f8a's claim logic too; they pin behavior, the concurrent-takeover race isn't exercised), rls.test.ts quick_add_requests isolation (test gap, RLS is in the migration; its fixed-id setup bug fixed in the fixup)
- migrations: 20261224201534_quick_add_requests.sql / supabase/rollbacks/20261224201534_quick_add_requests.down.sql (down proven: yes, re-proven after the fixup's anon revoke; generated types match shared/database.types.ts)
- lane suite: typecheck 0, lint 0, vitest 68/68 files 1273/1273 tests, build 0, e2e offline.spec.ts 3/3 passed, core.spec.ts 54 passed 2 skipped (fixup run; on the B2c-only run one core swipe test was a load flake, 4/4 on rerun); smoke warm-up failed and was ignored as the warm-up

## B2a — fix(canvas-sync): stop duplicate, stale and lost inbox items
- done: F13 selectAll pager (ICS feed coursework/completions, sync history); F14 duplicate pending cleanup in code after every sync (no migration), deleted copies excluded from counts and push; F15 every sync read/write throws on error, no stamp after failure; F16+F18 diffCanvas re-queue rules (supersede stale pending, skip when calendar or newest entry matches, skip deleted-after-approve, skip pending same fingerprint); F17 "final" is an exam only alone or as "final test(s)"; exams?/examinations?/midterms? matched; F22 unreadable saved link → 400 asking to paste again, GET reports not connected; missing TOKEN_ENCRYPTION_KEY stays a 500. Previously misclassified "Final Project" items return to the Inbox once.
- dropped: none
- conflict: tests/integration/api-endpoints.test.ts (tip's "saved link is stored encrypted" test and B2a's "can no longer be read" test both added at the same spot; kept both). server/canvas/client.ts merged cleanly with B1a's fixup (TextDecoder, unreachable(), blocked ranges) plus savedFeedUrl()/key().
- red check: red without the fix: canvas-review "two syncs at once queue each new item once" (16 rows, expected 8), api-endpoints "a saved link that can no longer be read…" (connected: true), plus diff.test.ts (4: final classify, changes-and-back, drop pending, deleted-after-approve) and supabase.test.ts selectAll (2) / none passed that should have failed
- migrations: none
- lane suite: typecheck 0, lint 0, vitest 71 files / 1292 tests passed, build 0, e2e core.spec.ts -g "Canvas card": 2 passed; smoke.spec.ts mobile: warm-up hit the known cold-start flake (quick-add toast), then 4/4 passed with --repeat-each=4

## B2b fixup — review Act on items
B2b fixup (2ca892b, fixup! on bb19b09): approve rolls back and returns to pending on apply/undo-write failure, reject/undo guarded on status, Gemini drops bad dates per entry.
Red check: all 8 new unit tests in apply.test.ts and extract-gemini.test.ts red at tip; tests/integration/syllabus.test.ts still passes.
Lane: typecheck 0, lint 0, vitest 69 files/1272 tests, build 0; e2e core 53 passed (swipe flick test core.spec.ts:318 timing flake), smoke cold-start flake.

## B1b fixup — review Act on items
- done: cron test stubs env with vi.stubEnv and clears mocks; service client made once in beforeAll.

## B3-quick-add — refactor(quick-add): cut dead code, branch on error codes
- done: F43 dead findDone removed, schema→type; F44 shared helpers (leftovers finished byte-identically in the fixup); F46 branches on HttpError.code instead of message wording, with new tests pinning every error-code tag; F47 allClasses required.
- dropped: F45 and colorChoices → .review/skipped.md
- red check: refactor, so no red check. Instead `git diff 41bc1c4 HEAD -- '*.test.ts' tests/` (the B1b fixup to the refactor tip) is additions only: +91 lines in server/quick-add/plan-add.test.ts, plan-done-span.test.ts, resolve.test.ts; no existing test line changed or removed.
- migrations: none
- lane suite: typecheck rc=0, lint rc=0, vitest 69 files / 1302 tests passed (quick-add, quick-add-several, quick-add-plans integration 3/56 passed), build rc=0, e2e core.spec.ts -g "quick add" 2/2 passed, smoke.spec.ts cold-start flake (first run after server start timed out on the quick-add toast; --repeat-each=4 gave 1 cold-start fail + 3 passes)

## B2d — fix(calendar): keep times, today and class data correct
- done: F28 drag keeps the item's own minute in 15-min steps (11:59pm stays); F29 completions re-keyed per form row when a meeting's start changes, collision-safe rounds, skip taken targets, run after the pattern save; F30 next class looks 8 days; F31 class save retry updates instead of duplicating; F32 today updates at local midnight and on visibilitychange; F33 old syllabus PDF removed on replace and on class delete (own folder, after the row); F34 isAllDay by local date/time.
- dropped: none. Known limits: two meetings swapping times on one day keep their done dates; failed rekey + leave keeps old keys.
- red check: red without the fix (mobile + desktop): "today moves to the new day at midnight" (stayed on Wed Dec 23), "class form: a failed save ... saves once on retry" (2 rows, expected 1), "class page: a new syllabus replaces the old file" (first.pdf left in storage); "week view: dragging 11:59pm work" (desktop only) red for the right reason after the lane's test fix (23:45 Wed instead of 23:59). Unit spot-checks: class-info next week red (null vs 2027-02-22); isAllDay red as "not a function" (new export). / Not red: none.
- drag-test fix (lane): the test dragged while the calendar's ink-in animation clipped the block (clip-path inset(0 100% 0 0)), so pointerdown hit .hg-col and no drag started (4/4 fail even with the fix). Added `await expect(block).toBeVisible()` and `await expect(page.locator('.page.sketching, .page.inking')).toHaveCount(0)` before scrollIntoViewIfNeeded: 4/4 pass with the fix, 2/2 fail without it.
- migrations: none
- lane suite: typecheck 0, lint 0, vitest 70 files / 1303 tests passed, build 0, e2e core.spec.ts 63 passed / 3 skipped / 0 failed (after the drag-test fix; no flakes)
- landed as one commit (batch + its fixup + drag-test fix): 1867141a61491e738b47c95ce419abde56357334

## B2e — fix(ui): keep unsaved input through updates, back and sign-out
- done: F35 no reload of a hidden tab while a form has unsaved changes; F36 browser Back asks the leave guard, Cancel goes back or to the calendar in a fresh tab (event and coursework forms; class form follows after B2d); F37 Escape closes swipe-to-close sheets (not repeats/IME); F38 a session that ends by itself keeps queued quick adds on the device, sent only by the same user (send-time session owner check), explicit sign-out drops only that user's adds; F39 scratch-pad saves serialized, refuse to write into another user's profile, "Saved" only for the newest text, close flushes unsent text; F40 touchcancel on an Inbox swipe puts the card back
- dropped: none
- red check: red without the fix: e2e "event form: Back asks before dropping typed changes, and Cancel in a fresh tab goes to the calendar" (phone + laptop), "laptop: Escape closes a popup", phone step "a swipe the system interrupts puts the card back undecided" in "review list: reject, undo, reject all", "scratch pad: closed while newer text waits to save, the newest text is the one kept"; unit spot checks save-note.test.ts "a save still waiting when someone else signs in never writes into their profile" and api.test.ts "never sends a quick add typed by one user with another user's session…" / none not red
- conflicts: none; src/lib/outbox.ts and outbox.test.ts auto-merged, keeping B2c fixup's 10s retry timer and B2e's stopOutbox / clearOutbox-only-this-user; outbox.test.ts 12/12
- migrations: none
- lane suite: typecheck 0, lint 0, vitest 75 files / 1324 tests passed, build 0, e2e auth-and-forms 7/8 + "coursework form: create, edit and delete an assignment" phone failed once (edit step, 5s wait for the edited item), 8/8 alone with --repeat-each=4 = load flake; core 58 passed / 4 skipped; offline 3/3
- lead fixup (2b84cd5): class form Cancel uses goBack(); new e2e "class form: Cancel in a fresh tab goes to the calendar" red on phone and laptop before, green after; class e2e 32/32.

## Full run at 2b84cd5 (after B2d, B2e)
- typecheck, lint, build pass; vitest 76 files / 1343 passed; e2e 81 passed, 2 failed, 5 skipped (336s). Failures: the swipe flick (fixed below) and the class form retry test, which exposed the form-loader race (fixed below).

## B3-shared — refactor(shared): define coursework kinds and small helpers once
- done: coursework kinds and labels defined once in shared/coursework.ts (form type buttons, review kind select and labels, server canvas/quick-add/syllabus/review use them); review's wait() and fab-morph's spring reuse the shared helpers (leave.ts, lib/spring.ts). Batch 9fa6034 + fixup 661e18a squashed into one commit.
- dropped: none
- red check: n/a (refactor); `git diff c304c7e -- tests/ '*.test.ts'` is empty, so existing tests pass unmodified
- migrations: none
- lane suite: typecheck 0, lint 0, vitest 73 files / 1335 tests passed, build 0, e2e (one -g each, after mobile smoke warm-up): coursework form create/edit/delete 2/2, manual exam or quiz type buttons 2/2, review list reject/undo/reject all + Check Canvas now 2/2, past-due syllabus Inbox item 2/2, Inbox Canvas quiz label 2/2, phone add sheet never scrolls 1 passed/1 skipped, phone popups swipe 2/2, status bar dims with popup 2/2, smoke quick add/Canvas review/ICS (mobile): cold-start flake (first run after server start failed on the quick-add toast, next 3 of --repeat-each=4 passed; the warm-up run passed too)
- landed-ready commit: 4fe884d
- lane: typecheck, lint, build pass; vitest 73 files / 1335 passed; touched e2e all passed on phone and laptop; no existing test changed.

## Flake fix — test(e2e): make the sheet flick and first quick add deterministic
- Flaky: core.spec "phone popups close by swiping" (step "a short flick closes it") and the first quick add after the e2e dev server cold-starts (smoke.spec:26, core.spec:112).
- Cause: pullSheet's flick speed came from wall-clock gaps between Playwright mouse calls, so a loaded machine made a flick read as a slow pull; on a cold server the first /dev-sw.js request (vite-plugin-pwa building the dev service worker, ~4.6s) plus compiling the /api route modules blocked Node, so the first /api/quick-add took ~3.8s and the toast missed its 5s window.
- Fix: pullSheet sends CDP mouse events with explicit timestamps (flick 8ms per 10px step, slow 50ms steps then 200ms hold), and a Playwright globalSetup (tests/e2e/warm-dev-server.ts) fetches /dev-sw.js?dev-sw and HEADs every /api route before the first test. Test-only; app velocity logic reads event.timeStamp correctly.
- Before/after under vitest load: swipe x10 7/10 -> 10/10; smoke x10 cold 9/10 -> 10/10; core "add, edit, complete and delete" x10 both projects 17/20 -> 20/20 (one before-failure was the cold toast, two were a separate line-122 edit flake that did not recur after).
- before/after under load: swipe 7/10 → 10/10, smoke 9/10 → 10/10, core add-edit-complete-delete 17/20 → 20/20; full e2e 70 passed, 2 skipped.

## B3-ui — refactor(ui): share reduced motion, form scaffolding and labels
- done: shared reduced-motion check, form scaffolding (new src/components/form-bar.tsx) and labels across the three form pages, popups/modal, review swipe, erase/land animations, item popup, class page, coursework sheet and hour grid. 20 files, +83/-86.
- dropped: none
- red check: n/a (refactor); `git diff c27d266 -- tests/ '*.test.ts'` is empty, so existing tests pass unmodified
- migrations: none
- lane suite: typecheck 0, lint 0, vitest 76 files / 1343 tests passed, build 0, e2e (both projects, after mobile smoke warm-up): auth-and-forms.spec.ts 10 passed, core.spec.ts 65 passed / 5 skipped / 0 failed, screenshots.spec.ts 2 passed (SCREENSHOT_DIR pointed at scratchpad so tracked screenshots/ stayed untouched); no flakes. The warm-up hit the known cold-start quick-add toast flake (ignored by design).
- landed-ready commit: 6c4782dee954ec17499568921c5fa987c96ef207
- review: approve; lead fixup removed three leftover double blank lines. Lane: vitest 76 files / 1343 passed; auth-and-forms 10, core 65 passed / 5 skipped, screenshots 2; no existing test changed.

## B4 — chore(ui): cut stale and narrating comments
- done: cut stale and narrating comments (src, server, shared, eslint config, styles.css section banners), dropped the unused --highlight/--on-highlight CSS aliases (no references left), docs/development.md setup line (Node 22, npm ci), moved the e2e class ids (CS_ID, MATH_ID) and the day-view item(page, text) locator helper into tests/e2e/helpers.ts; behavior unchanged
- dropped: none
- red check: n/a (no behavior change). Checked instead: `node scripts/new-comments.mjs` lists nothing; `git diff c27d266 -- tests/` only moves the ids/item helper into helpers.ts and deletes 3 comments (same locator, no assertion changes)
- conflicts: none (cherry-pick onto c27d266 merged cleanly)
- migrations: none
- lane suite: typecheck 0, lint 0, vitest 76 files / 1343 tests passed, build 0, e2e core 65 passed / 5 skipped (both projects), screenshots 2/2 (both projects, 48 shots to a scratch dir); smoke warm-up failed on the first quick-add toast (known cold-start flake, ignored)
- comments were deleted, not reworded, because scripts/new-comments.mjs flags any reworded comment line (F53, F55, F56, F58). Lane: vitest 1343 passed; core 65 passed / 5 skipped; screenshots 2/2.

## Form-loader race — fix(ui): keep typed form input when a load finishes late
- done: the class, coursework and event form loaders ignore a load that a newer one replaced (live flag), so a late load can no longer wipe typed input. It shows under React StrictMode (dev and e2e); in production only a query-string or timezone change mid-load could hit it. Found from the class form retry flake: under StrictMode's double effect run the second load reset the form after the test typed the name.
- test: e2e "forms: a load that finishes late never wipes what was typed" delays the second load; red on phone and laptop before (class and coursework forms), 6/6 after; auth-and-forms 12/12, core form tests 6/6.
- review: approve; Act on fixed: the slow pull moves at flick spacing and only the 200ms hold keeps it open, so the held-still rule is tested again (mutation check: disabling it fails "a short, slow pull springs back"); warm-up is best-effort (allSettled); the late-load test says so when no second load comes. Consider, not done: src/features/settings/canvas-settings.tsx load() has no stale guard (shows data, loses no input).
