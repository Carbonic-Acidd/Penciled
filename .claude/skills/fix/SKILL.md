---
name: fix
description: Take a bug or small change from description to an open PR. Branch (in a worktree), research, fix with tests, verify, screenshot UI changes, review, then commit, push and open a PR in the project's format. Use when the user types /fix <description>.
argument-hint: <what's wrong or what to change>
disable-model-invocation: true
---

# /fix

Task: **$ARGUMENTS**

Do every step, in order. Don't stop to ask unless the task is truly ambiguous or a step needs something only the user can do.

## 1. Branch

- Pick the type: `fix/` for a bug, `feat/` for new behavior, `chore/` for tooling, docs or tests only. Name: 2–4 kebab-case words (`fix/week-overlap`).
- Start from the latest main: `git fetch origin main`.
- If other sessions might be working in this checkout (uncommitted changes, or you're not on `main`), use a worktree:
  ```sh
  git worktree add ../penciled-<short-name> -b <type>/<short-name> origin/main
  cd ../penciled-<short-name> && npm ci && cp ../<main-checkout>/.env .env   # or: npm run env:local
  ```
  Otherwise: `git switch -c <type>/<short-name> origin/main`.
- In a worktree, use your own e2e port for every Playwright run: `export E2E_PORT=<5175-5199>`.

## 2. Research

Send the **researcher** subagent the task and anything you already know. Ask for its plan: root cause, files, fix, tests, whether the UI changes, risks.
Read its plan critically; check the root cause against the code yourself before relying on it.

## 3. Before screenshots (UI changes only)

Before touching code, take the "before" shots on the untouched branch:
- If the affected screen or state isn't in `tests/e2e/screenshots.spec.ts`, add an entry to `SCREENS` first (keep it; it's part of the change).
- `npm run db:start` if needed, then `SCREENSHOT_DIR=screenshots/before npm run screenshots`.

## 4. Implement

- Make the smallest change that fixes the root cause. Follow `CLAUDE.md` (layout, naming, rules). Record a real design choice in `DECISIONS.md`.
- Add or update a test that fails without the fix: unit test next to the code, integration test in `tests/integration/`, or e2e in `tests/e2e/` for UI flows.

## 5. Verify

Run until everything passes:
```sh
npm run check        # typecheck, lint, unit + integration tests (integration needs `npm run db:start`)
npm run build
npm run test:e2e     # when UI, routes, API or database changed
```
Never skip, delete or weaken a test to get green. If a test was already failing on main, say so in the PR.
Tests write to the dev user's data; `npm run db:reset` restores the seed.

## 6. After screenshots (UI changes only)

- `SCREENSHOT_DIR=screenshots/after npm run screenshots`.
- Look at the relevant before/after pairs yourself and confirm the change shows.
- Copy only the relevant pairs into `screenshots/pr/before/` and `screenshots/pr/after/` (same file names).

## 7. Review

Send the **reviewer** subagent the plan (from step 2) and the branch name. It starts fresh, runs the checks and returns PASS/FAIL with issues.
Fix every must-fix issue (and should-fix issues unless you have a reason not to), rerun step 5, and send the reviewer again. Repeat until PASS.

## 8. Commit, push, PR

- Commit with Conventional Commits, one short line: `fix(calendar): keep 11:59pm work on its day`. Types: fix, feat, chore, test, docs, refactor, perf, style, ci.
- `git push -u origin <branch>`.
- Proof (UI changes): `scripts/publish-proof.sh <branch-with-slashes-as-dashes> screenshots/pr` uploads the images to the `pr-proof` branch and prints Markdown to embed. If that fails, write in Proof that the shots are in the CI run's `screenshots` artifact.
- Write the body in `.github/pull_request_template.md` format (Goal, Fix, Why, Testing, Proof), short sentences, filled in, no leftover HTML comments. See the example in `CLAUDE.md`.
- Open the PR against main:
  ```sh
  gh pr create --base main --title "<commit line>" --body-file <body.md>
  # if gh pr create isn't available:
  gh api repos/{owner}/{repo}/pulls -f base=main -f head=<branch> -f title="<commit line>" -F body=@<body.md> --jq .html_url
  ```

## 9. Report

Reply with the PR link and a two-line summary: what was wrong, and what changed.
If you used a worktree, mention its path; remove it after merge with `git worktree remove ../penciled-<short-name>`.
