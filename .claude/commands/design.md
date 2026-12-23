---
description: Design a new screen, component, visual style or animation as several options, applying the project's design and taste skills, then build the strongest and open a PR with every option shown.
argument-hint: <what to design or animate>
---

# /design

Design this: $ARGUMENTS

Create a todo list before starting: Taste, Ground, Options, Build, Verify, Ship.

## 0. Load design and taste skills first

Before anything else, list .claude/skills/ and read every skill about design, taste, UI, visual style, typography, color, layout, motion or animation, plus frontend-design if it's installed. They set the bar for every option. Pass their paths to every subagent and tell it to read them first. If none exist, say so and continue.

## 1. Branch and ground

Fetch origin and create a branch from origin/main named by "Branch and PR names" in CLAUDE.md (feat/<area>-<what>). Follow .claude/skills/how/SKILL.md on the screens and components involved. Collect the existing design tokens (colors, type, spacing, radii, motion durations and easing) so options reuse them instead of inventing new ones.

## 2. Options

Follow .claude/skills/arena/SKILL.md with 3 candidates, or 2 for a small tweak, each a distinct visual direction within the existing brand. Add the taste skills' criteria to the rubric.

For animation, each candidate also states duration, easing and trigger, and supports prefers-reduced-motion.

Each candidate saves screenshots at phone and laptop sizes, plus a short screen recording for animation, to .pr-assets/<branch>/arena-<n>/.

Arena picks a base and grafts the best of the others. Keep every candidate's screenshots and recordings, including the losers; the walkthrough artifact needs all of them. If the user wrote "let me pick", create the walkthrough artifact now, share its link, wait for their choice, then continue.

## 3. Build

Finish the chosen design. tdd only for logic; typescript-best-practices and unslop always.

## 4. Verify

Follow .claude/skills/prove-it-works/SKILL.md at phone and laptop sizes. For animation, also check it with reduced motion turned on.

## 5. Ship

Always create the interactive walkthrough artifact, however many options there were. It shows every option arena made, including the ones that lost: each one's phone and laptop screenshots, its recording for animation, its direction, its rubric scores, and which one won and why.

Then open the PR by "Pull requests" in CLAUDE.md without asking: the winner's screenshots and videos attached, and the walkthrough link under Proof. Never merge it.

## Report

The PR URL, the walkthrough artifact URL, which option won and why, and what was grafted from the others.
