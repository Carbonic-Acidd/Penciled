---
name: prove-it-works
description: Verifies finished work against the real artifact (runs the app, exercises the changed feature, reads the actual stored value, inspects the diff) instead of a proxy, a self-report or "it compiles", and saves screenshots as proof. Use after completing any task and before declaring it done, before opening a PR, and when checking work done by subagents.
---

# Prove it works

Verify every task output by checking the real thing directly. Don't infer from proxies, self-reports or "it compiles."

Why: unverified work has unknown correctness. Indirect checks (file timestamps, output freshness, agent self-reports, cached screenshots) feel cheaper than looking, but acting on a wrong inference costs far more than checking the source.

After completing any task, ask: "how do I prove this actually works?"

## Check the real thing, not a proxy

- Check that a process is alive directly, not through derived state.
- Read the actual value, not a cached or derived copy.
- When verification fails, suspect the observation method before the system.

## Code and features

- Build it. Necessary, not sufficient.
- Run it and exercise the actual feature path.
- Check the full chain: does data flow from input to output?
- For integrations, test the full communication path end to end.

## Running this app

The e2e test is the proof. Don't write one-off Playwright scripts: they repeat what a test does, take several tries to get right, and are thrown away.

1. Run `bash scripts/check.sh` (typecheck, lint, unit + integration tests, build) and `node scripts/new-comments.mjs`. Stop and fix on any failure.
2. From the diff, list each user-facing flow the change touches, plus the edge cases that matter: empty, invalid input, failure, long text, time zones.
3. Make sure an e2e test step drives each flow. Add one to the closest spec in `tests/e2e/` if none does, using `tests/e2e/helpers.ts` (`signIn`, `phone`, `openAddSheet`, `pullSheet`, `service`, `DEV_USER_ID`). For anything that writes data, assert the stored row through `service`. Never use production data or real accounts.
4. Call `await proofShot(page, '<flow>')` at each state worth showing. It does nothing unless `PROOF_DIR` is set.
5. Run only the affected tests, at phone (390x844) and laptop (1280x820) sizes: `PROOF_DIR=.pr-assets/<branch> npm run test:e2e -- -g "<test name>"`. Screenshots land at `.pr-assets/<branch>/<flow>-<phone|laptop>.png`; each test's video lands in `.pr-assets/<branch>/run/<test>-<project>/video.webm` (`run/` is cleared on every proof run). Copy the videos you'll attach to `.pr-assets/<branch>/<flow>-<phone|laptop>.webm`.
6. Look at every screenshot and video yourself. A green test with a wrong-looking screen is not a pass.
7. Run `npm run db:reset` to restore the seed. The full e2e suite runs in CI on the PR, not locally.

Always use the npm scripts (`npm run test:e2e`, `npm run e2e:install`), never bare `npx playwright`: the browsers live in `node_modules`.

## Delegation

Trust artifacts, not self-reports. Agents report what they intended, not always what happened. When checking delegated work, inspect the git diff, file contents and runtime behavior, not the summary.

Subagents can write test steps for independent flows in parallel, but only one e2e run happens at a time: the tests share the dev user's data. A subagent's "passed" is not proof; run the test and look at its screenshots yourself.

## Script the check

The strongest proof is a deterministic check that reruns. A test in `tests/e2e/`, a `*.test.ts` or an integration test reruns in CI on every PR, so put the check there rather than in a throwaway script.

## Final report

Table: flow, viewport, result, evidence (screenshot path or script output). For anything you couldn't verify directly, say so and why. Never mark a flow passed that you didn't see work.
