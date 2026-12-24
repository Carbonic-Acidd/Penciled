---
description: Find the root cause of a bug, fix it with a regression test, prove it works, then open a PR.
argument-hint: <the bug: what happens, what should happen, where>
---

# /fix

Fix this bug: $ARGUMENTS

Spend effort finding the cause, not on new ideas. No refactors, new features or redesigns. Note anything else you spot under "Seen, not fixed" in the report.

## Size it first

Fetch origin and create a branch from origin/main named by "Branch and PR names" in CLAUDE.md (fix/<area>-<what>).

**Small path:** the bug sits in one area, the cause is clear from reading the code, and the fix touches no schema, auth, RLS, sync or data deletion and stays under about 150 changed lines. Create a todo list (Read, Failing test, Fix, Run, Review, Ship) and:

1. Read the code on the failing path.
2. Write a test that fails for the cause you found (tdd). Run it and see it fail.
3. Fix the root cause. Write no comments.
4. Run what's described in "Run" below.
5. Review it once as in "Review" below.
6. Ship it as in "Ship" below.

If it doesn't fit these limits, or the cause turns out unclear, take the full path.

**Full path:** create a todo list (Reproduce, Locate, Prove, Fix, Run, Review, Ship) and follow the steps below.

## 1. Reproduce

Pin down the exact symptom: steps, expected versus actual, error text. Reproduce it for real with a failing test or by driving the app with an e2e test (see the verify skill). If you can't reproduce it, gather evidence (logs, console, network, stored rows) and say what's missing before guessing. Ask the user only if the report is too vague to try.

## 2. Locate

- Trace the failing path with .claude/skills/how/SKILL.md.
- Write 2 to 4 hypotheses for the cause. Spawn one haiku investigator per hypothesis, in parallel. Each looks for evidence for and against (code, `git log -S`, recent diffs, logs) and returns evidence with path:line. No fixes.
- If it used to work, check `git log` on the affected files. When a test can tell good from bad, use `git bisect run` with it.
- Decide the root cause from the evidence. Fix causes, not symptoms: if the fix would be a special-case branch where it crashes, keep looking upstream.

## 3. Prove the bug

Follow .claude/skills/tdd/SKILL.md: a regression test that fails for the cause you found, or the closest check it allows.

## 4. Fix

Make the smallest change that fixes the root cause. Write no comments: put meaning in names and tests. typescript-best-practices applies.

## Run

`bash scripts/check.sh`, then only the e2e tests the change touches, with proof for anything visible: `PROOF_DIR=.pr-assets/<branch> npm run test:e2e -- -g "<test name>"` (prove-it-works). The full e2e suite runs in CI.

## Review

One review pass, never skipped. Spawn a fresh subagent with the branch diff and REVIEW.md, not your conclusion; it reads the code the diff touches and returns blockers with path:line. Fix each blocker through tdd and rerun only what it affects. On the full path, if the fix touches auth, RLS, migrations or deleting data, follow .claude/skills/interrogate/SKILL.md on the diff as well.

## Ship

Run unslop on the diff, then open the PR by "Pull requests" in CLAUDE.md. The summary states the root cause in one sentence. Open it without asking once the fix is verified. Merge it only if the user asks. If you couldn't reproduce the bug or prove the root cause, don't open a PR; report the evidence and what's missing.

## Report

The PR URL, the root cause in one sentence, the failing-before and passing-after evidence, and anything seen but not fixed.
