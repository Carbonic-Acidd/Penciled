---
name: interrogate
description: Adversarially reviews code changes or a design with several independent reviewers, each attacking from a different angle, then delivers a judged verdict without applying any changes. Use for "interrogate", "adversarial review", "challenge this", "stress test this code", "find blind spots", or "tear this apart".
disable-model-invocation: true
---

# Interrogate

Spawn several reviewers to attack a change from independent angles. All reviewers run on the same model, so their independence comes from different lenses and fresh contexts. A finding raised by two or more lenses independently is high-confidence; a finding from one lens is worth reading but weighted lower.

The deliverable is a judged verdict. Do NOT apply changes.

## Models

- You (main session): scope, intent, synthesis, lead judgment.
- Reviewers: model sonnet, read-only. Use opus for the Correctness and Security reviewers when the change touches auth, permissions or RLS, data migrations, sync, or anything that deletes user data.

## Step 1: Scope

- If the user points at files, a diff or a design doc, use that.
- On a feature branch, use `git diff origin/main...HEAD` (or the right base branch).
- If the user refers to recent work, gather those files.

Write the diff plus the surrounding files reviewers need to /tmp/interrogate-<slug>/, so each reviewer reads it from disk instead of you pasting it into every prompt.

## Step 2: State the intent

Write one paragraph on what the change is trying to accomplish, drawn from the user's message, commit messages, the PR description and the code. Reviewers judge whether the work achieves the intent well, not whether the intent is right. If you're unsure of the intent, ask the user before continuing.

## Step 3: Spawn reviewers

Spawn 4 reviewers in one message. For a small diff, drop the least relevant lens and run 3. Each gets the same prompt with a different lens:

- **Correctness**: logic errors, edge cases, empty and failure states, async and race conditions, date and time-zone math.
- **Security and data**: auth and permission checks, one user reaching another's data, secrets, input validation, injection.
- **Design and code quality**: wrong layer, leaky abstractions, duplication, needless complexity, unclear names, what could be deleted.
- **Tests and failure modes**: untested behavior, tests that would still pass if the code were broken, missing error handling, how it fails in production.

Reviewer prompt:

> You are reviewing a change. Intent: <intent>. The diff and context are in <path>. Your lens: <lens>. Look hard for real problems through this lens, and also report anything serious outside it. Read the surrounding code before claiming something is wrong. For each finding give: a title; severity (critical, major, minor); location (path:line); what's wrong; a concrete scenario where it breaks; a suggested fix; your confidence (high, medium, low). At most 10 findings. If you find nothing serious, say so. Don't invent issues.

## Step 4: Synthesize

As results come back:

- Collect every finding.
- Merge duplicates that different reviewers described differently, and note which lenses raised each.
- Mark findings raised by 2 or more lenses as highest signal.
- Note disagreements, where one reviewer flags something another explicitly says is fine.

## Step 5: Lead judgment

You are the lead reviewer: a pragmatic senior engineer, not a neutral aggregator. Reviewers see only a slice of the codebase. You know the goal, the constraints and the tradeoffs already made, so use that context aggressively.

Sort every finding into one bucket:

- **Act on**: real issues in correctness, security or maintainability given the actual goals. These would block a real PR.
- **Consider**: legitimate points, but unclear whether they're worth the cost right now.
- **Noted**: technically valid but not actionable now: premature, low impact, or context-dependent.
- **Dismissed**: wrong, nitpicky, or missing context.

Before listing an Act on finding, read the code yourself and confirm it's real.

## Output format

### Intent

The intent paragraph from Step 2.

### Reviewers

One line each: - <lens> (<model>): N findings

### Act on

For each: the problem, which lenses raised it, why it matters.

### Consider

For each: the problem, which lenses raised it, the tradeoff.

### Noted

A brief list.

### Dismissed

Each with a one-line reason, so the user can override your judgment.

### Agreement map

Where lenses agreed, where they diverged, and what that pattern says about the change.
