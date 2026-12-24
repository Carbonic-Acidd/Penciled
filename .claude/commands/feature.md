---
description: Build a new feature end to end with parallel agents. Understand, design, build, test, review, then open a PR.
argument-hint: <what the feature should do>
---

# /feature

Build this feature: $ARGUMENTS

You are the orchestrator. Keep judgment for yourself and hand mechanical work to subagents as each skill says. When you reach a phase, read the skill file it names and follow it.

## Size it first

Fetch origin and create a branch from origin/main named by "Branch and PR names" in CLAUDE.md (feat/<area>-<what>).

**Small path:** one area, a clear spec, no schema, auth, RLS or sync change, and under about 150 changed lines. Create a todo list (Read, Failing test, Build, Run, Review, Ship) and:

1. Read the code the feature touches. Restate it as acceptance criteria and state your assumptions.
2. Write a test that fails without the feature (tdd). Run it and see it fail.
3. Build it. Write no comments. For new UI or motion, apply the design and taste skills named in step 0 of .claude/commands/design.md.
4. Run what's described in "4. Run" below.
5. Review it once as in "5. Review" below.
6. Ship it as in "6. Ship" below.

If it doesn't fit these limits, or grows past them, take the full path.

**Full path:** create a todo list of phases 1 to 6 and keep it current. Run independent work in parallel. Never wait on one subagent when another can start.

## 1. Understand

Follow .claude/skills/how/SKILL.md for every system the feature touches, with all explorers in one parallel batch. Restate the feature as acceptance criteria. If something blocks the design, ask up to 3 questions now, all at once. Otherwise state your assumptions and continue.

## 2. Design

Follow .claude/skills/architect/SKILL.md, which runs arena for the sketch. If the design touches schema, auth, RLS or sync, follow .claude/skills/interrogate/SKILL.md on the sketch and fold in the Act on findings.

If the feature includes new UI, visual design or animation, read and apply the design and taste skills as described in step 0 of .claude/commands/design.md, and pass their paths to every subagent working on that part.

Keep going without stopping unless the user wrote "with checkpoint".

## 3. Build

Implement against the sketch as in architect's Phase D: independent modules in parallel, one sonnet subagent each, and you review every diff. Follow tdd and typescript-best-practices throughout. Write no comments, and tell every subagent the same. Commit after each green cycle with `<type>(<area>): ...` messages.

## 4. Run

`bash scripts/check.sh`, then only the e2e tests the change touches, with proof for every visible flow: `PROOF_DIR=.pr-assets/<branch> npm run test:e2e -- -g "<test name>"` (prove-it-works). The full e2e suite runs in CI.

## 5. Review

Small path: one review pass, never skipped. Spawn a fresh subagent with the branch diff and REVIEW.md, not your conclusion; it reads the code the diff touches and returns blockers with path:line.

Full path, started at the same time as step 4:

- .claude/skills/thermo-nuclear-code-quality-review/SKILL.md on the branch diff.
- .claude/skills/swarm/SKILL.md.

Fix every blocker and Act on finding through tdd, and rerun only the checks each fix affects. Stop after 2 fix rounds. If anything is still open, leave the PR a draft (skip `gh pr ready`) and list what's left under Impact.

## 6. Ship

Run unslop on the diff, then open the PR by "Pull requests" in CLAUDE.md, with the screenshots, videos and artifact link it asks for. Open it as soon as the steps above are done, without asking. Merge it only if the user asks.

## Report

The PR URL, then one line each: what was built, the main design decision, anything left open.
