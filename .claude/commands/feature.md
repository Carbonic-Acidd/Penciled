---
description: Build a new feature end to end with parallel agents. Understand, design, build, test, review, then open a PR.
argument-hint: <what the feature should do>
---

# /feature

Build this feature: $ARGUMENTS

You are the orchestrator. Keep judgment for yourself and hand mechanical work to subagents as each skill says. When you reach a phase, read the skill file it names and follow it. Create a todo list of the phases below before starting and keep it current.

Run independent work in parallel. Never wait on one subagent when another can start.

## 0. Branch

Fetch origin. Create a branch from origin/main named by "Branch and PR names" in CLAUDE.md (feat/<area>-<what>).

## 1. Understand

Follow .claude/skills/how/SKILL.md for every system the feature touches, with all explorers in one parallel batch. Restate the feature as acceptance criteria. If something blocks the design, ask up to 3 questions now, all at once. Otherwise state your assumptions and continue.

## 2. Design

Size it first:

- Small (one module, no schema, auth or sync change): sketch the types and signatures yourself. Skip arena.
- Otherwise: follow .claude/skills/architect/SKILL.md, which runs arena for the sketch.

If the design touches schema, auth, RLS or sync, follow .claude/skills/interrogate/SKILL.md on the sketch and fold in the Act on findings.

If the feature includes new UI, visual design or animation, read and apply the design and taste skills as described in step 0 of .claude/commands/design.md, and pass their paths to every subagent working on that part.

Keep going without stopping unless the user wrote "with checkpoint".

## 3. Build

Implement against the sketch as in architect's Phase D: independent modules in parallel, one sonnet subagent each, and you review every diff. Follow tdd, typescript-best-practices and unslop throughout. Commit after each green cycle with `<type>(<area>): ...` messages.

## 4. Test and review, in parallel

Start these at the same time:

- .claude/skills/prove-it-works/SKILL.md on every changed flow, saving screenshots and recordings to .pr-assets/<branch>/.
- .claude/skills/thermo-nuclear-code-quality-review/SKILL.md on the branch diff.
- .claude/skills/swarm/SKILL.md, if it exists.

Then fix every blocker and Act on finding through tdd, and rerun only the checks each fix affects. Stop after 2 fix rounds. If anything is still open, open the PR as a draft and list what's left under Impact.

## 5. Ship

Open the PR by "Pull requests" in CLAUDE.md, with screenshots and videos attached and, for animations or several options, the walkthrough artifact. Open it as soon as the steps above are done, without asking. Never merge it.

## Report

The PR URL, then one line each: what was built, the main design decision, anything left open.
