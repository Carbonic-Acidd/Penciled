---
name: verify
description: Run Penciled for real and check a change end to end, from a fresh clone, headless, on local test data only. Use after a change to the app or API, before opening a PR, or when asked to verify, run or screenshot Penciled.
---

# Verify a change in the running app

Everything here runs against local Supabase in Docker with the seeded test users. Never point it at production: no `vercel` commands, no `supabase db push`, no `--remote`.

## 1. Set up (fresh clone or worktree)

A worktree goes under `.worktrees/` (gitignored), so every tool in the session can read it: `git worktree add .worktrees/<name> -b <branch> origin/main`.

```sh
npm ci
npx supabase status >/dev/null 2>&1 || npx supabase start -x studio,imgproxy,mailpit,edge-runtime,logflare,vector,supavisor,postgres-meta
npm run env:local          # writes .env from local Supabase; leaves an existing one alone
npm run db:reset           # migrations + seed: dev@penciled.local / password123 (and other@penciled.local)
npm run e2e:install        # once: Chromium into node_modules
```

No Docker means no app and no integration tests: say so, don't fake it.

## 2. Checks

`bash scripts/check.sh`: typecheck, lint, unit + integration tests, build. It ends with a list of what failed.

## 3. Before and after shots (UI changes)

The screenshot spec signs in as the dev user, adds its own test items, removes them, and shoots each main screen at phone (390×844) and laptop (1280×820) width.

Commit your work on its branch first, then shoot `origin/main` and your branch:

```sh
git switch --detach origin/main
SCREENSHOT_DIR=screenshots/before npm run screenshots
git switch -
SCREENSHOT_DIR=screenshots/after npm run screenshots
```

Compare `screenshots/before/<mobile|desktop>-<screen>.png` with `after/` by opening both images. If the changed screen isn't in `tests/e2e/screenshots.spec.ts`, add it there. Check light and dark theme when colors change.

## 4. The flow itself

Run only the e2e tests that cover the change: `npm run test:e2e -- -g "<test name>"`, or with `PROOF_DIR=.pr-assets/<branch>` in front to save PR screenshots and videos (see prove-it-works). If none does, add a step to the closest spec in `tests/e2e/` that fails without the change, using `tests/e2e/helpers.ts`. The full suite runs in CI on every PR. Use the npm scripts, never bare `npx playwright`. Playwright starts the dev server (port 5174) and the built app (5175) on its own.

Running another worktree at the same time: `E2E_PORT=5181 npm run test:e2e`, and only one worktree runs e2e or integration tests at once (they share the dev user's data).

## 5. Clean up

`npm run db:reset` restores the seed. Stop only the servers you started.
