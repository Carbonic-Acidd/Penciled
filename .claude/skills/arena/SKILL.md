---
name: arena
description: Runs several parallel candidates at the same task, picks the strongest as a base, and grafts the best parts of the others into it. Use for /arena, "arena this", "throw it in the arena", or when one attempt at a non-trivial artifact (a design, component, UI or animation) would lock in the wrong shape.
disable-model-invocation: true
---

# Arena

Fan out N parallel attempts at the same task. Read every candidate end to end. Pick the strongest as the base, graft the best ideas from the others into it, and verify the result.

## Models

- You (main session): frame, pick, graft, verify.
- Candidates: model sonnet. Use opus only if the user asks, or if sonnet candidates for a hard design problem all came back weak.
- Cross-judge: model sonnet, fresh context, read-only.

Every candidate runs on the same model, so variety has to come from the directions you assign, not from the model.

## Start

Create a todo list with one item per phase before launching anything: Frame, Fan out, Cross-judge, Pick, Graft, Verify. The arena runs on its own; the list keeps phases from silently disappearing.

## Phase A: Frame

Every candidate gets the same prompt plus its own direction, so the prompt is the contract. Get it right before spawning anything.

- **Artifact**: state exactly what each candidate produces.
- **Rubric**: state what success looks like, then turn it into 3 to 6 gradeable criteria. Concrete: "Adds a --dry-run flag that skips writes." Vague: "code is correct." The rubric is for you and the judge; candidates only see the task.
- **N**: 3 by default, 2 for small tasks, 4 at most.
- **Directions**: give each candidate a different one, for example simplest possible / most idiomatic to this codebase / most capable. For UI, distinct visual directions. Two candidates with the same direction waste a run.
- **Grounding**: write the task, constraints and relevant file paths to one shared file every candidate reads.
- **Output paths**: each candidate gets its own location. For code, a detached git worktree, so no branch is created: `git worktree add --detach .worktrees/arena-<slug>-<n> HEAD`. Otherwise /tmp/arena-<slug>/candidate-<n>/. Never let two candidates write to the same path.

## Phase B: Fan out

Spawn all N subagents in one message, in the background. Each gets the task, its direction, the grounding file path and its output path, and must produce the artifact plus a short rationale naming the alternatives it considered and rejected.

The rationale is required. Without it you can't tell whether a candidate's structure is principled or accidental, and grafting turns into guesswork.

For UI or animation work, each candidate also saves a screenshot or short screen recording of its result to .pr-assets/<branch>/arena-<n>/. The PR uses these for its artifact link of all options.

If a candidate fails to produce output, continue with the rest and note the dropout.

## Phase C: Cross-judge

After every candidate has finished, spawn one judge. Spawning earlier means it sees partial or empty outputs and reports them as dropouts. The judge gets the rubric and the candidates under neutral labels (A, B, C) in shuffled order, without their directions. It scores each criterion and recommends a base with reasons. It runs while you read in Phase D.

## Phase D: Pick a base

Read every candidate end to end before picking. Skimming favors whichever one looks most familiar.

Score each candidate against the rubric criterion by criterion, not on overall feel. Compare with the judge. Agreement confirms the pick. Disagreement means one of you is biased or the rubric was ambiguous, so reread both rationales before deciding.

Pick the base a future maintainer could extend most easily without breaking invariants. When two feel tied, take the one with the smaller surface and cleaner boundaries.

Record the pick, the reason and the judge's verdict in a short synthesis note next to the base.

## Phase E: Graft

Walk each losing candidate once more for what's worth porting into the base. Usually it's one or two things per candidate, not most of it.

Fold each graft in by hand so the result stays coherent under one mental model. Don't paste mechanically.

Record each graft and the candidate it came from, plus each rejected idea and why. The rejections are the most useful part of the record: future readers learn from what was considered and dropped.

If candidates converged on the same shape, that's a strong agreement signal. Note it and ship that shape; no graft needed. If they diverged wildly, Phase A was under-specified. Reframe and re-run instead of averaging the divergence.

## Phase F: Verify

The synthesized result gets the same scrutiny as any other work: typecheck, lint, tests, and running it (the prove-it-works skill). The arena doesn't earn a pass.

If verification finds a problem the arena missed, either Phase A was wrong (reframe and re-run) or a candidate got it right and you missed the graft (back to Phase E). Don't paper over it.

Then remove every candidate worktree with `git worktree remove`. Keep their screenshots and recordings.

## Outputs

One synthesized artifact, plus a short synthesis note beside it naming the base, the grafts with their source candidates, the rejections, any dropouts, and the verification result.
