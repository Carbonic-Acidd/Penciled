# Verdict: chore/full-repo-review (7deb640) against main (0869d87)

By a reviewer who did none of the work. **Better than main, and worth merging, after the first two items under "New problems" are settled.** It is more correct and more secure. It is not simpler: it adds code, bundle size and complexity.

## Measurements

| | main | branch | difference |
|---|---|---|---|
| Source, lines of code (TS, CSS, JS; no tests) | 15,263 in 158 files | 15,731 in 162 files | +468 (+3.1%) |
| Comment lines in source | 1,792 | 1,716 | -76 |
| Tests, lines of code | 7,617 in 74 files | 10,187 in 88 files | +2,570 (+34%) |
| SQL, lines of code (3 down files included) | 305 in 9 files | 327 in 15 files | +22 |
| Docs outside `.review/` | 1,198 | 1,198 | 0 |
| `.review/` notes (before this file) | 0 | 645 in 7 files | +645 |
| Cyclomatic complexity, total | 6,800 over 2,298 functions | 7,120 over 2,413 | +320 (+4.7%) |
| Complexity per function, mean | 2.96 | 2.95 | same |
| Functions over 15 / over 20 | 58 / 35 | 63 / 37 | +5 / +2 |
| Duplicated lines, source (jscpd) | 75 (0.44%) | 71 (0.41%) | -4 |
| Packages (production) / npm audit | 544 (33) / 4 moderate | 544 (33) / 4 moderate | same |
| Main JS bundle (gzip) | 751.76 kB (219.55) | 759.96 kB (222.70) | +8.20 kB (+3.15) |
| CSS bundle (gzip) | 100.03 kB (20.75) | 99.97 kB (20.74) | same |
| Unit and integration tests | 1,158 | 1,355 | +197 |
| E2E tests, counted per screen size | 69 | 144 | +75 |
| Line / branch coverage, no e2e | 45.6% / 44.9% | 48.0% / 45.9% | +2.4 / +1.0 points |
| Line coverage of `server/` / `src/` | 93.8% / 18.6% | 95.2% / 20.2% | +1.4 / +1.6 points |

Largest files, by raw lines: `styles.css` 1,800 to 1,782, `sketch-keyboard.tsx` 736 to 726, `keyboard-words.ts` 550 to 535, `review-page.tsx` 485 to 500, `class-form-page.tsx` 476 to 499. Complexity grew most in `quick-add.tsx` (179 to 223) and `outbox.ts` (40 to 70). The most complex function, `chooseDone`, went from 116 to 115.

Speed, sides alternating, median:

| | main | branch | |
|---|---|---|---|
| `vite build`, 4 runs | 6.1 s | 5.8 s | no real difference; runs overlap |
| `tsc`, 3 runs | 9.9 s | 9.6 s | no real difference |
| Unit + integration suite, 3 runs | 34.2 s | 39.6 s | slower; it runs 197 more tests |
| `zonedToUtc`, 5 runs | 20.1 µs | 22.0 µs | about 10% slower per call, too small to notice |

An earlier round of the suite gave 58 to 100 s while the machine was busy, so I repeated it and used the second round. No change on the branch made the app measurably faster, and page speed was not measured.

Main's suite ran on the branch's database schema. Its RLS file (15 tests) fails there because its made-up push address is now refused, so 15 tests are missing from main's coverage and time.

## Do the new tests prove the fixes?

- **All fixes removed at once** (main's source, the branch's tests): 103 unit and integration tests fail and two test files can't load. In e2e, 73 fail and 62 pass. 17 of the 103 fail only because a new function is missing, which is weaker proof. Three of the 73 e2e failures are older tests, probably upset by data the failing tests left behind.
- **One fix removed at a time:** 15 removals covering 14 fixes, and the named test failed every time. They are marked "proven alone" below.
- **The branch as it is:** all 1,355 unit and integration tests pass. E2E: 134 passed, 7 skipped, 1 failed on a page-load timeout before the test began; that test then passed 6 of 6.

## Security fixes

| Problem on main | Fix on the branch | Test |
|---|---|---|
| `src/lib/sign-out.ts:13`: sign-out leaves the push subscription, so the next person on the device gets the last user's notifications | `src/lib/push.ts`, `sign-out.ts:8` | proven alone |
| `src/features/quick-add/quick-add.tsx`: an add in flight at sign-out lands on the next user's calendar | owner recorded; `src/lib/outbox.ts:57`, `src/lib/api.ts:7` | both proven alone |
| `src/lib/use-profile.ts`: a late scratch-pad save can go into the next user's profile | the save names its user | proven alone |
| `src/app/use-app-sync.ts:67`: the next user sees the last user's Inbox count | reset when the user changes | e2e fails on main |
| `server/push/sender.ts:32`: the server posts to any address a user stores | list of known push hosts, 10 s timeout, database check | proven alone; see new problem 1 |
| `server/canvas/client.ts:32`: a Canvas host name may point at a private address, and the reply has no size limit | address check at `client.ts:47`, 5 MB cap at `:58` | address check proven alone |
| `init_schema.sql:245`: the syllabus bucket takes any type and size | PDF only, 10 MB | an RLS test covers it; I did not undo the migration |
| `server/crypto.ts:30`: accepts a shortened auth tag | length fixed at 16 | fails on main; low value, since it needs database write access |

One gap remains in the Canvas check: the name is looked up once to check it and again to fetch it, so a hostile DNS server could answer differently the second time.

The new `quick_add_requests` table has RLS, explicit grants and an isolation test. I read the three migrations and their down files and found no fault in the SQL. I did not run the down files.

## Correctness fixes

Proven alone:
- approving one Inbox item twice adds it once (`server/review/apply.ts:152` on main)
- resending a quick add adds it once (`server/quick-add/quick-add.ts`)
- overlapping Canvas syncs queue each item once, and "Don't import" sticks (`server/canvas/sync.ts:39` on main)
- a Canvas date that changes and changes back is noticed, and "Final Project" is no longer an exam (`server/canvas/diff.ts:8` on main)
- an event typed after 11pm lands tomorrow (`server/quick-add/plan-add.ts:83` on main)
- daylight-saving gaps east of UTC (`shared/time.ts:62` on main)
- weekly items that start at midnight end on their last day in the .ics feed (`server/ics/build-ics.ts:85,116` on main)

The new e2e test fails on main's code and passes on the branch:
- a half-typed date blanks the event form
- a late save closes the next form, and a slow quick add pulls you off your page
- a retried save makes a second event, assignment or class; two tabs double a class's meetings; a double click makes two semesters
- a bad replacement syllabus loses the good one
- dragging 11:59pm work changes its time, and "today" goes stale at midnight
- Back drops typed changes without asking
- a failed quick add overwrites the next sentence, and the scratch pad loses text
- "Approve all" rejects duplicates after a failure, and the Inbox editor changes a typed date

## REVIEW.md checks, both sides

| Check | main | branch |
|---|---|---|
| Tables have RLS and grants; service-role queries filter by user | no fault found | no fault found, new table included |
| Tokens and the feed link stay off the browser | no fault found | same, now tested |
| One user's data reaches another | 4 ways, all through state left on the device (first four rows of the security table) | none found |
| Item on the wrong day or time | 7 found: late-night adds, "this weekend" on a Sunday, drag, zones east of UTC, .ics end dates, .ics due markers past midnight, impossible syllabus dates | 1 left: an impossible date from Gemini quick add (`shared/quick-add.ts:167`); `2027-02-30` becomes March 2. Also on main |

## New problems the branch adds

1. **Some Chrome users may lose notifications.** `server/push/sender.ts:5` and the `security_hardening` migration allow only `fcm.googleapis.com` for Chrome. [A push vendor's API documentation](https://www.copernica.com/en/documentation/restv4/rest-get-push-websubscription) shows a real-looking address on `jmt17.google.com/fcm/send/`. With such an address, turning notifications on fails with a raw database error, and an existing subscription is deleted. I confirmed the pattern refuses it. How many browsers get that host is unknown. Main accepts it.
2. **Signing out on the laptop turns off the phone's notifications.** Sign-out ends the session everywhere, and `src/lib/sign-out.ts:28` now drops the push subscription on any ended session. After signing in again, notifications stay off until turned back on in Settings. Read in the code, not run on two devices.
3. **A waiting add that always fails is resent every 10 seconds.** `src/lib/outbox.ts:127` never backs off or gives up. In a simulation it sent 61 times in 10 minutes, and the add behind it never went. Each try can use a Gemini call from the free quota. Main also gets stuck, but has no timer.
4. **An Inbox item can vanish if the server dies mid-approve.** `server/review/apply.ts:166` marks it approved before adding it, and `server/canvas/diff.ts:77` never offers an approved item again. Seen in a simulation. Main would show it again instead, at the risk of a duplicate. The window is small.
5. **Work due at 11:59:59pm gets a zero-length entry in the .ics feed** (`server/ics/build-ics.ts:141`, `DURATION:PT0M`). Confirmed by running it. Some calendars may hide it. Minor.

## Recurring problems

The last column holds proposals, not adopted rules.

| Pattern and how I counted | main | branch | Missed on the branch | Proposed prevention |
|---|---|---|---|---|
| 1. Effects that load, then set state, with no guard (read every async `useEffect`) | 9 | 5 | `canvas-settings.tsx:63`, `notification-settings.tsx:18`, `settings-page.tsx:96`, `use-token-status.ts:20`, `use-saved-colors.ts:13`; none loses typed text | `let live` guard or `useCached`; a REVIEW.md check |
| 2. Supabase calls whose `error` is dropped (syntax-tree script plus reading; harmless cleanups included) | about 37 | about 30 | worst: `server/syllabus/syllabus.ts:51`, where a failed read can queue duplicates; also `api/canvas-sync.ts:15`, `class-form-page.tsx:155,321`, `archive-page.tsx:18` | throwing helper, ideally a lint rule |
| 3. Server reads that can pass 1,000 rows (read each unlimited select; per-class ones left out) | 6 | 2 | events in `server/ics/feed.ts:9`; the user list in `syncAllUsers`, `server/canvas/sync.ts` | `selectAll` for any read that grows |
| 4. Writes unsafe to retry or stop halfway (read each multi-step write) | 11 | 3 | approve (new problem 4), `class-form-page.tsx:318-321`, add semester in `classes-page.tsx` | ids or guarded state changes, and a failure-path test |
| 5. Device state not tied to a user (read sign-out, storage and queue code) | 8 | 0 | none found | record the owner, check at send time; add to REVIEW.md |
| 6. Time math outside `shared/time` (grep for day-length constants, local `Date` getters, dates shown with no zone) | 6 | 3 | `src/lib/format.ts:53` and `keyboard-words.ts:400` use the device's zone; `context.ts:32` is harmless | lint rule; test a zone east of UTC, 11:59pm and both clock changes |
| 7. Branching on message text (grep) | 4 | 0 | `resolve.ts:159` still rewrites a message, but branches on a code | error codes; a REVIEW.md check |
| 8. Copied code (lists of coursework kinds; reduced-motion queries in TS) | 13; 10 | 6; 1 | `diff.ts:4`, `build-items.ts:7,8`, `list-view.tsx:7` | jscpd in CI, failing above 1% (now 0.41%) |
| 9. `history.back()` outside the router (grep) | 3 | 0 | none | lint ban |
| 10. Dates and times checked only by regex (grep) | 8 | 3 | `shared/quick-add.ts:167,168`, `shared/review.ts:4` | `z.iso.date()` and `z.iso.time()`; limits on every bucket; checked fetch for user links |
| 11. Comment lines (cloc) | 1,792 | 1,716 | `new-comments.mjs` reports none added | run that script in CI |
| 12. Fixed waits in e2e tests (grep) | 11 | **21, worse** | 10 more than main, mostly in `quick-add.spec.ts` | wait for a state, not a time |
| 13. Tests that pass without their rule | not counted | not counted | roughly 90 of the new tests also pass on main; many pin rules main already kept | red check for every fix; `fix.md:19,42` and `feature.md:81` already ask for it |

## Verdict

- **Simpler: no.** More code, more complexity, a slightly bigger bundle. Duplication was already tiny.
- **More secure: yes.** The sign-out and shared-device fixes matter most, because REVIEW.md ranks that failure first. The server address checks are useful hardening.
- **More correct: yes, clearly.** This is the reason to merge. The bugs are real: their tests fail on main.
- **Not worth it: parts of it,** below.

Commits that weren't worth it, or barely:
- `e9b09b4`, `3456cc2`, `3ba6652`, `7deb640` (`.review/` notes): don't merge them. CLAUDE.md sends unfinished work to GitHub issues, and the open items here would be lost in a log.
- `8122f28` (cut comments): a wash. It removes 100 lines, but some explained behavior the code doesn't make obvious, such as how the phone keyboard types.
- `d1d4b85`, `cdf2add` (shared helpers): harmless, small gain; duplication fell by 4 lines.
- `c0b678c` (undo an add already being sent): works, but adds a lot of quick-add complexity for a rare case.
- `25cab9b` (years below 100): very small value.

## Not measured

- Page speed, or anything on a real iPhone, on Vercel, on hosted Supabase or with real Gemini.
- Real push delivery, and which Chrome versions use the other Google host.
- The down migrations, and main's app running on the new schema beyond its test suites.
- Coverage from e2e tests.

# After the verdict

Written by the lead of the review, not by the independent reviewer. Everything above is the reviewer's text about `7deb640`, unchanged.

| New problem | What happened | Commit |
|---|---|---|
| 1. Push address of some Chrome users | Fixed. Chromium's source gives `jmt17.google.com` to Beta, Dev and Canary builds, so the server and a new migration now accept it. The down migration was run and restores the old check. | `e22e775` |
| 2. Laptop sign-out turns off the phone's notifications | Fixed by ending only this device's session. Signing in on the phone again is no longer needed, but a lost phone can't be signed out from the laptop. | `c8fd795` |
| 3. Endless resend every 10 seconds | Fixed: 10 s, 20 s, 40 s and so on, up to 10 minutes. It still never gives up, so an add behind a permanently failing one still waits. | `7f3cd2d` |
| 4. Item lost if the server dies mid-approve | Not fixed. The window is small, and main's version risks a duplicate instead. | |
| 5. Zero-length .ics entry at 11:59:59pm | Fixed: it lasts one minute. | `1f743ce` |

One correction: the impossible date from Gemini quick add (`2027-02-30`) does not become March 2. `isPossible` in `server/quick-add/parse-gemini.ts` refuses the plan, and the rule parser takes over. The schema alone would accept it, on both sides.

Each fix has a test that failed before it.
