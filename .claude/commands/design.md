---
description: Design a new screen, component, visual style or animation as several options, applying the project's design and taste skills, then build the strongest and open a PR with every option shown.
argument-hint: <what to design or animate>
---

# /design

Design this: $ARGUMENTS

## 0. Load design and taste skills first

Before anything else, list .claude/skills/ and read every skill about design, taste, UI, visual style, typography, color, layout, motion or animation, plus frontend-design if it's installed. They set the bar for every option. Pass their paths to every subagent and tell it to read them first. If none exist, say so and continue.

## Size it first

Fetch origin and create a branch from origin/main named by "Branch and PR names" in CLAUDE.md (feat/<area>-<what>).

**Small path:** the user already described the look or motion they want, it changes one existing component or screen, and it stays under about 150 changed lines. There is nothing to choose between, so skip the options. Create a todo list (Read, Failing test, Build, Run, Review, Ship) and:

1. Read the component and collect the design tokens it should reuse, as in step 1.
2. Write a test that fails without the change (tdd), covering behavior and, for motion, reduced motion.
3. Build it to the spec. Write no comments.
4. Run what's described in "4. Run" below.
5. Review it once as in "5. Review" below.
6. Ship it as in "6. Ship" below.

Otherwise, or when the look is still undecided, take the full path: create a todo list (Ground, Options, Build, Run, Review, Ship) and follow steps 1 to 6.

## 1. Ground

Follow .claude/skills/how/SKILL.md on the screens and components involved. Collect the existing design tokens (colors, type, spacing, radii, motion durations and easing) so options reuse them instead of inventing new ones.

## 2. Options

Follow .claude/skills/arena/SKILL.md with 3 candidates, or 2 for a small tweak, each a distinct visual direction within the existing brand. Add the taste skills' criteria to the rubric.

For animation, each candidate also states duration, easing and trigger, and supports prefers-reduced-motion.

Each candidate saves screenshots at phone and laptop sizes, plus a short screen recording for animation, to .pr-assets/<branch>/arena-<n>/.

Arena picks a base and grafts the best of the others. Keep every candidate's screenshots and recordings, including the losers; the walkthrough artifact needs all of them. If the user wrote "let me pick", create the walkthrough artifact now, share its link, wait for their choice, then continue.

## 3. Build

Finish the chosen design. tdd for logic; typescript-best-practices always. Write no comments.

## 4. Run

`bash scripts/check.sh`, then only the e2e tests the change touches, with proof at phone and laptop sizes: `PROOF_DIR=.pr-assets/<branch> npm run test:e2e -- -g "<test name>"` (prove-it-works). Check light and dark theme, and for animation, reduced motion. The full e2e suite runs in CI.

## 5. Review

One review pass, never skipped. Spawn a fresh subagent with the branch diff and REVIEW.md, not your conclusion; it reads the code the diff touches and returns blockers with path:line. Run web-design-guidelines on the changed UI in the same round. Fix each blocker and rerun only what it affects.

## 6. Ship

On the full path, create the interactive walkthrough artifact. It shows every option arena made, including the ones that lost: each one's phone and laptop screenshots, its recording for animation, its direction, its rubric scores, and which one won and why. On the small path, the artifact shows the change's screenshots and recordings, labeled.

Run unslop on the diff, then open the PR by "Pull requests" in CLAUDE.md without asking: the screenshots and videos in the body, and the artifact link under Proof. Merge it only if the user asks.

## Report

The PR URL, the artifact URL, and on the full path which option won and why, and what was grafted from the others.
