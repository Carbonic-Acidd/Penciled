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
