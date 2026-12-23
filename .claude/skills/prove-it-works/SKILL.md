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

1. Set up and run the gates as in the verify skill, sections 1 and 2 (`npm run check`: typecheck, lint, unit + integration tests, build). Stop and fix on any failure.
2. Start the dev server in the background (`npm run dev`, or `-- --port <n>` in a worktree) and wait until its URL responds.
3. From the diff, list each user-facing flow the change touches, plus the edge cases that matter: empty, invalid input, failure, long text, time zones.
4. Drive each flow with a Playwright script at phone (390x844) and laptop (1440x900) sizes, signed in as the seeded dev user (dev@penciled.local / password123). Never use production data or real accounts.
5. Check the real result, not just the screen: no console errors, no failed network requests, and for anything that writes data, query local Supabase and read the stored row.
6. Save a screenshot of each verified state to .pr-assets/<branch>/<flow>-<phone|laptop>.png. PRs attach these with gh pr create --attach.
7. Run the existing e2e suite (`npm run test:e2e`), then stop the dev server and run `npm run db:reset` to restore the seed.

## Delegation

Trust artifacts, not self-reports. Agents report what they intended, not always what happened. When checking delegated work, inspect the git diff, file contents and runtime behavior, not the summary.

For several independent flows, run them in parallel with one sonnet subagent per flow. Each writes and runs its Playwright script and returns the script path, screenshot paths, and raw console and network errors. Then look at every screenshot yourself and rerun any script whose result looks off. A subagent's "passed" is not proof.

## Script the check

The strongest proof is a deterministic script that reruns the same comparison, not a one-time look. Write it, run it, and keep it and its output where the user can rerun it (for example /tmp/prove-<branch>/). Commit it only for large or complex work, such as a big migration, where the trail has to be auditable later.

## Final report

Table: flow, viewport, result, evidence (screenshot path or script output). For anything you couldn't verify directly, say so and why. Never mark a flow passed that you didn't see work.
