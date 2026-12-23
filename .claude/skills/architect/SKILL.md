---
name: architect
description: Designs a change before code is written by sketching the caller's usage, types, function signatures and module structure, picking the strongest of several sketches, then implementing against it and redesigning if it proves wrong. Use for /architect, "architect this", "design this", or non-trivial work where jumping straight to code would lock in the wrong shape.
disable-model-invocation: true
---

# Architect

Design before implementing. Sketch types, signatures, class shapes and module boundaries with unimplemented bodies (`throw new Error("not implemented")`) and pseudocode. Pick the best sketch, then fill in code against it. If implementation proves the sketch wrong, throw it out and redesign.

## Models

- You (main session): grounding judgment, choosing the sketch, implementation decisions, reviewing all code.
- Explorers, sketch candidates and judges: as set in the how and arena skills.
- Parallel fill-in workers (Phase D): model sonnet.

## Start

Create a todo list with one item per phase before starting: Ground, Sketch, Agree, Implement, Scrap. Keep it updated so no phase silently disappears.

## Phase A: Ground

Build a real mental model of every system the new code touches by running the how skill on each. Use its critique mode when the existing structure is the constraint the design has to push against.

Naming a file isn't grounding; produce the traced model the how skill prescribes. If the design changes who owns what or which layer does what, also find out why the current shape exists (git log, git blame, the code itself) and write it down, so the reason becomes a constraint instead of a guess.

Save the grounding to /tmp/architect-<slug>/grounding.md so sketch candidates can read it without you repeating it in every prompt.

Skip Phase A only for genuinely greenfield work with nothing to integrate.

## Phase B: Sketch

Run the arena skill on the design-sketch task, with the grounding file as shared input. Each candidate produces a design package, in this order:

1. **Usage**: the calling code, written as if the API already existed.
2. **Types** derived from that usage.
3. **Signatures** with unimplemented bodies.
4. **Module map**: files, what each owns, what depends on what.
5. **Rationale**: alternatives considered and rejected, and why.

Candidates must be whole-shape alternatives (different boundaries or data models), not small fixes inside one shape. In arena's Frame phase, give each a different direction, for example: simplest thing that works / extends existing patterns / built for the next likely feature.

Arena returns one synthesized design. Record its synthesis decision in the rationale.

## Phase C: Agree (opt-in)

Default: go straight to implementation with the synthesized design. No checkpoint.

Pause for sign-off only when the user asks ("with checkpoint", "show me before implementing"). Then show the synthesized design and wait.

Either way, the sketch can land as its own commit, so later commits read as filling in bodies against a stable contract. Planned, scoped breakage during fill-in is fine. For adversarial pressure before implementing, run the interrogate skill on the sketch.

If the user pushes back on the shape, at a checkpoint or later, treat it as new grounding evidence: re-ground and re-run Phase B before writing more code.

## Phase D: Implement against the sketch

Replace unimplemented bodies with code and pseudocode with logic, using the tdd skill. The sketch is the contract.

When the sketch splits into independent modules, fill them in parallel: one sonnet subagent per module, each given the sketch, the grounding file and its module. Keep anything that needs judgment for yourself, and review every diff before it lands.

Surface deviations; don't absorb them. If a function needs a parameter the sketch didn't plan for, decide whether the sketch was wrong, a requirement was missed, or the implementation is overreaching, and say which.

## Phase E: Scrap when the architecture is wrong

If implementation keeps producing friction the sketch can't absorb, throw the sketch out. Don't bolt fixes onto a wrong design.

The signal is a repeated pattern, not a single hard case:

- The same shape of workaround showing up in unrelated code.
- Several unrelated edge cases that each need a special-case branch.
- Types that need escape hatches to compile (`any`, casts, optional fields that are always set in practice).
- Reaching for a lock or sync when the sketch said state wasn't shared.
- Callers needing to know the abstraction's internal rules to use it.
- Two or more Phase D deviations of the same shape.

Use judgment. Some problems are legitimately complex; complexity in the data is not complexity in the design.

When you scrap:

1. Run the how skill over what's been built, so the lessons become inputs, not vibes.
2. Redesign as if the new constraints had been known on day one.
3. Subtract before adding: the new sketch should be smaller than the old one before it grows.
4. Return to Phase B.

## Outputs

The usage sketch comes first and the types are derived from it. Small change: one file of new types and signatures. Larger work: a module map plus type definitions. The rationale ships alongside (for example docs/designs/<slug>.md) with the usage sketch, the rejected alternatives and the synthesis decision.
