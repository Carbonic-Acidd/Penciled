---
name: swarm
description: Sends up to 5 persona agents at the running app in parallel, each trying to break it the way a different kind of student would, then confirms every reported bug by rerunning its reproduction. Use for /swarm, "swarm it", "try to break it", or a bug hunt on a branch before opening a PR.
disable-model-invocation: true
---

# Swarm

Real students break the app in ways tests don't. Send several personas at the running app at once, each with its own goals and habits, then keep only the bugs you can reproduce yourself.

The deliverable is a list of confirmed bugs. Don't fix anything.

## Models

- You (main session): scope, personas, confirming bugs, the verdict.
- Personas: model sonnet, one subagent each. They drive the browser and don't edit code.

## Step 1: Scope and app

- Target the flows the branch changed (`git diff origin/main...HEAD`), plus the calendar, which every flow returns to. With no diff, the whole app.
- Set up and start the app as in the verify skill, sections 1 and 2, then `npm run dev` in the background. Wait until it responds.
- Write the target URL, the changed flows and the login (dev@penciled.local / password123) to /tmp/swarm-<branch>/brief.md.

## Step 2: Personas

Pick up to 5, the ones the change can hurt most. Fewer for a small change.

- **Rushed phone student** (390x844): quick-adds work between classes, taps fast, double-taps Save, leaves mid-edit, rotates the phone.
- **Planner** (1440x900): sets up a full semester of classes, edits a recurring class, marks single meetings done, checks the week across a daylight-saving change.
- **Importer**: pastes a Canvas feed link, uploads a syllabus, works through the Inbox, approves some and rejects others, re-syncs.
- **Keyboard and screen reader user**: keyboard only, at 200% zoom, with reduced motion on. Checks focus order, labels and that nothing needs a hover.
- **Chaos student**: empty fields, very long names, emoji, 11:59pm and midnight times, dates far ahead, going offline mid-save, two tabs at once, back button everywhere.

## Step 3: Fan out

Spawn every persona in one message, in the background. Each prompt has the brief path, the persona, its viewport, and these rules:

- Read the brief. Write Playwright scripts under /tmp/swarm-<branch>/<persona>/ and run them against the local app. Never touch production or real accounts.
- Start every item you create with `swarm-<persona>` so you can find it, and delete only items with that prefix.
- Spend about 15 minutes trying to break things the way this persona would.
- For each bug: title, steps to reproduce as a script path, expected versus actual, a screenshot, and console or network errors. At most 8 bugs. Don't report style opinions, and don't invent bugs.

All personas share the dev user, so collisions between them are expected. Treat a bug that only appears when two personas edit the same item as a finding only if one student with two tabs could hit it too.

## Step 4: Confirm

For every reported bug, rerun its script yourself and look at the screenshot. Keep only the ones you saw happen. Merge duplicates, and note which personas hit each one. More than one persona hitting the same bug is a stronger signal.

Then stop the dev server and run `npm run db:reset` to restore the seed.

## Output

- **Confirmed**: for each bug, severity (critical, major, minor), the personas that hit it, the steps, expected versus actual, and the script and screenshot paths.
- **Not reproduced**: one line each, with why.
- **Personas run**: one line each, with how many bugs it reported.
