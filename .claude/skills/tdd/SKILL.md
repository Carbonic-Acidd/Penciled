---
name: tdd
description: Fixes bugs test-first by writing a focused regression test that fails before the fix and passes after it, and fills in new pure logic test-first when a cheap unit test exists. Skips a new test when the test path is unclear, expensive or integration-heavy, and uses the closest practical check instead. Use when the user asks for TDD, a failing test or a regression test, when fixing a bug with an obvious cheap local test target, or when the architect skill fills in logic against a sketch.
---

# TDD

When fixing a bug with a clear, cheap test path, make the broken behavior executable before changing production code. The goal is a focused regression test that fails before the fix and passes after it.

Don't force a test when it would be impractical. If the test would need broad harness setup, brittle mocks, slow end-to-end infrastructure, production-only state, vague reproduction steps or large unrelated fixture churn, skip the new test and use the closest useful check instead.

## Tests in this project

Use the test, typecheck and lint scripts in package.json. Don't invent commands.

- Cheap: Vitest unit tests next to the file (`*.test.ts`) for pure logic such as quick-add parsing, date and time-zone math, and Canvas or ICS mapping. This is the default target.
- Sometimes cheap: Vitest component tests, only if the project already has a component test setup.
- Expensive: Playwright end-to-end tests. Don't add one for a small fix. For UI bugs, use the prove-it-works skill as the check.
- Any test that touches dates freezes time and time zone (fake timers, fixed TZ).

## Models

- You write and judge every test and every fix, and run the single regression test yourself so you see its exact failure.
- Broad runs (full test suite, typecheck, lint) go to a haiku subagent that reports only failures: file, test name, error. This keeps long test output out of your context.

## Bug fix workflow

1. Understand the bug: intended behavior, current behavior, affected path, smallest observable reproduction.
2. Choose the narrowest executable check. Prefer the closest existing unit, component or regression test for that code path. If no practical test path is obvious, don't create one from scratch just to satisfy this workflow.
3. Write the failing test first: the smallest focused test that would have caught the bug. It encodes intended behavior, not the current implementation.
4. Run it before fixing. Confirm it fails for the intended reason. If it passes, or fails for an unrelated reason, fix the test or reproduction before touching the implementation.
5. Fix the bug with the smallest production change that gives the intended behavior and keeps nearby contracts.
6. Rerun the regression test and confirm it passes.
7. Run nearby validation (adjacent tests, typecheck, lint, scenario checks) when the change has broader risk.

## New logic

When filling in a function that is pure logic with a cheap unit test target, write one failing test per behavior before the body, then the same run, fail, implement, pass loop. UI, Supabase and cross-page behavior don't get tests first; check them with prove-it-works.

## If a failing test is impractical

Don't silently skip the regression step. Before fixing, say why a failing test is impossible or not worth the cost, then use the closest executable check: a targeted script, a manual reproduction command, browser automation through prove-it-works, a log assertion, or a focused integration check.

Prefer no new test over a bad test. A bad test mostly tests mocks, encodes implementation details, depends on timing or unrelated global state, needs expensive infrastructure for a small fix, or would be deleted right after proving the fix.

## Guardrails

- Don't change tests to match a wrong implementation.
- Don't weaken existing assertions unless the expected behavior genuinely changed and the reason is clear.
- Keep the regression test focused on the bug. No broad fixture churn or unrelated coverage.
- If the bug is flaky, make the test deterministic where possible and say what signal it locks down.
- If the bug exposes a broader class of failures, land the focused regression first, then consider sibling coverage.
- Tests follow the typescript-best-practices and unslop skills too: no comments, and the test name says what it checks.

## Final response

Report the evidence, not just the outcome:

- The failing-before test or check, and the failure it produced.
- The passing-after run, and any nearby validation.
- If you couldn't show failing-before evidence, why not, and the closest check you used instead.
