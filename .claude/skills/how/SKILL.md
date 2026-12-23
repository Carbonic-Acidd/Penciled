---
name: how
description: Explains how part of the codebase works (a subsystem, feature flow, runtime path or overall architecture) and answers placement questions such as where code should live or which layer owns it. Can also critique the architecture. Use for "how does X work", walkthroughs before changing code, onboarding onto a subsystem, or "where should this go".
---

# How

Answer "how does X work?" at the level of a senior engineer onboarding onto a subsystem: enough to build a working mental model, not annotated source code.

Two modes:

- **Explain** (default): explore the code, then explain it.
- **Critique**: explain first, then have critics find architectural problems. Use when the user asks for issues, problems or improvements, not just understanding.

## Models

- You (main session): scope the question, write the explanation, judge critiques.
- Explorers: the built-in Explore subagent with model haiku. Read-only.
- Critics: model sonnet, read-only.

## Explain mode

### Step 1: Scope

Classify the question: a subsystem, a feature flow, an architectural overview, a runtime trace ("what happens when a user submits X"), or a placement question. If it's ambiguous, state your best-guess reading and proceed. Don't ask; the user can redirect.

Judge complexity:

- **Simple** (one module, one function, a narrow question): explore it yourself and go to Step 3.
- **Complex** (spans several files, services, or client and server): go to Step 2.

When in doubt, treat it as simple. You can still spawn explorers if you hit a wall.

### Step 2: Explore in parallel (complex only)

Split the question into 2 to 4 non-overlapping slices so explorers don't duplicate work. Example for "how does Canvas sync work?": data model and storage / the trigger and request path / parsing and error handling. Narrow questions need 2; broad subsystems up to 4.

Spawn all explorers in one message. Each prompt contains the question, its slice, and these instructions:

- Glob for relevant directories; grep for key types, functions and component names.
- From an entry point, follow the thread: callers, callees, data flow, type definitions. Read the code; don't infer from file names.
- Stop when you can describe the path from input to output (or trigger to effect) with no hand-waved step.
- Return only: components (name, path, one-line role); the flow as numbered steps with path:line; files read; anything surprising or easy to get wrong. Under 400 words. No prose explanation.

Overlap between explorers is fine; you reconcile it.

### Step 3: Explain

Write the explanation yourself from the explorers' findings or your own exploration. Reconcile overlaps; where explorers contradict each other, read the code to settle it. Present it in the format below.

## Output format

Use only the sections the question needs.

- **Overview**: 1 to 2 paragraphs. What it is, what it does, why it exists. Enough to decide whether to keep reading.
- **Key concepts**: the types, services or abstractions needed to follow the rest, one line each. Not exhaustive.
- **How it works**: the core. What triggers it, each step, where data goes, the decision points. Prose, not pseudocode. Name files and functions (path:line) so the reader can go look. Code snippets only when genuinely necessary.
- **Where things live**: a short map of the files and folders needed to start working in this area.
- **Gotchas**: surprising behavior, history that explains odd-looking code, known sharp edges.

For a placement question, end with a direct answer: where it should live and why that layer owns it.

Define any term a first-year CS student may not know, in one clause, the first time it appears. Every claim rests on code you or an explorer actually read.

## Critique mode

1. Run explain mode fully. The explanation must stand on its own.
2. Spawn 3 critics in one message. Each gets the explanation (so it doesn't re-explore), the relevant file paths, and one lens:
   - **Boundaries and ownership**: wrong layer, leaky abstractions, circular dependencies, callers needing internal knowledge.
   - **Data and state**: duplicated sources of truth, unclear state ownership, consistency, failure handling.
   - **Simplicity and change cost**: what's over-built, what the next likely feature would break, what can be deleted.

   Each critic reads the code before citing it and returns at most 8 findings, each with: location (path:line), the problem, a concrete consequence, a suggested direction, and confidence (high, medium, low).
3. Judge as a pragmatic lead, not an aggregator. Sort every finding into:
   - **Act on**: architectural problems worth fixing now.
   - **Consider**: real concerns, but cost and benefit are unclear.
   - **Noted**: valid, low priority.
   - **Dismissed**: wrong, missing context, or style preference, with a one-line reason.

   A problem raised by two lenses independently is stronger signal.

Present the explanation first and the critique verdict below it, so someone who only wants to understand the system can stop reading after the explanation.
