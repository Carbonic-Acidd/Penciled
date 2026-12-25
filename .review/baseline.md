# Baseline (origin/main 0869d87, 2026-12-24)

Local only: Supabase in Docker on 127.0.0.1, Node 24.21.0, Windows 11. `scripts/migrate-production.mjs` skips unless `VERCEL_ENV=production`.

| Check | Result | Time |
|---|---|---|
| `supabase db reset` (migrations + seed) | pass | 20s |
| typecheck (`tsc --noEmit`) | pass | 8s |
| lint (`eslint .`) | pass, 0 warnings | 12s |
| unit + integration (`vitest run`) | 65 files, 1158 tests passed | 61s |
| build (`vite build`) | pass | 6s |
| e2e (Playwright, phone + laptop) | 67 passed, 2 skipped | 4.1m (249s) |

Build output (client): `index-*.js` 751.76 kB (gzip 219.55 kB), `keyboard-words-*.js` 45.16 kB (gzip 21.72 kB), `workbox-window-*.js` 5.65 kB (gzip 2.20 kB), `index-*.css` 100.03 kB (gzip 20.75 kB).

## Already failing

Nothing on main fails. The first `vitest run` on a fresh worktree failed every file with "Vitest failed to find the runner" / "Cannot read properties of undefined (reading 'config')" before any test ran. A single file and a full rerun both passed with no change, so it was a cold-start environment flake, not a code failure, and there was nothing to fix.

# Phase 4 rerun (branch 1fb54ea, 2026-12-24)

Same machine. The suites ran side by side on three separate local Supabase stacks, so these times can't be compared with the baseline's. Phase 5 times both sides alone.

| Check | main 0869d87 | branch 1fb54ea |
|---|---|---|
| db reset, typecheck, lint, build | pass | pass |
| unit + integration | 65 files, 1158 passed | 76 files, 1343 passed (64 / 1170 unit, 12 / 173 integration) |
| e2e | 67 passed, 2 skipped | 85 passed, 5 skipped, 0 failed (phone 40, laptop 42, offline 3) |
| `index-*.js` | 751.76 kB (gzip 219.55) | 754.90 kB (gzip 220.85) |
| `keyboard-words-*.js` | 45.16 kB | 45.17 kB |
| `index-*.css` | 100.03 kB (gzip 20.75) | 99.97 kB (gzip 20.74) |

No regression. The five skips are phone-only or laptop-only tests on the other size. No flake this run.

## After the swarm fixes (branch e4265da)

The swarm found 25 bugs, all fixed test-first in 29 commits; see [swarm.md](swarm.md). Full rerun, again split across three stacks:

| Check | Result |
|---|---|
| typecheck, lint, build, `new-comments.mjs` | pass |
| unit + integration | 76 files, 1355 passed (64 / 1182 unit, 12 / 173 integration) |
| e2e | 137 passed, 7 skipped, 0 failed (phone 49, laptop 51, offline 3, quick-add and Inbox specs 34) |
| `index-*.js` | 759.96 kB (gzip 222.70), 8.20 kB more than main |
| `index-*.css` | 99.97 kB (gzip 20.74) |

The original reproduction scripts were run again on the fixed app, and the bugs are gone.

## After the verdict's fixes (final code)

Run again after `1f743ce`, split across the same three stacks. Later commits touch only proof shots in tests and these notes.

| Check | Result |
|---|---|
| db reset with all four migrations, typecheck, lint, build, `new-comments.mjs` | pass |
| unit + integration | 76 files, 1357 passed |
| e2e | 137 passed, 7 skipped, 0 failed |
| `index-*.js` | 759.95 kB (gzip 222.72), 3.17 kB gzip more than main |
| `index-*.css` | 99.97 kB (gzip 20.74) |

One Inbox test failed twice in the first pass, on phone and laptop, only because a proof shot waited until the toast had gone. The shot was removed and the whole Inbox file then passed at both sizes, with and without capture.
