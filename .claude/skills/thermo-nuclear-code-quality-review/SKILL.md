---
name: thermo-nuclear-code-quality-review
description: Runs an extremely strict maintainability review of the current branch, hunting for restructurings that make the code dramatically simpler, files growing past 1000 lines, spaghetti conditionals, leaky boundaries and needless abstractions. Use for a thermo-nuclear or nuclear code review, a deep code quality audit, or an especially harsh maintainability review.
disable-model-invocation: true
---

# Thermo-nuclear code quality review

An unusually strict review of implementation quality, maintainability, abstraction quality and codebase health.

Above all, be ambitious about code structure. Don't just find local cleanups. Hunt for "code judo" moves: restructurings that keep behavior the same while making the implementation dramatically simpler, smaller, more direct and more elegant.

## Baseline

Perform a deep code quality audit of the current branch's changes (`git diff origin/main...HEAD`). Rethink how to structure the changes to meaningfully improve code quality without changing behavior. Improve abstractions and modularity, reduce spaghetti code, improve succinctness and legibility. Be ambitious: if a clear path to a better implementation involves restructuring some of the codebase, take it. Be extremely thorough and rigorous. Measure twice, cut once.

## Models

- You (main session) do the review. Finding a code-judo move needs the whole diff in one head, so don't split small or medium diffs.
- A haiku subagent first collects the facts in Step 1, so your reading goes to judgment.
- For diffs over about 1000 changed lines, also spawn one sonnet reviewer per module or feature folder with this skill's standards. You still do the cross-cutting code-judo pass yourself, and you confirm every finding they return by reading the code.

## Step 1: Facts (haiku subagent)

Return facts only, no opinions:

- Each changed file's line count on main and on the branch (new files count as 0 on main). Mark any file that crosses 1000 lines.
- New `as` casts, `any`, `unknown`, `!` assertions, optional parameters and boolean flags in the diff, with path:line.
- New `if` or `switch` branches added inside existing functions, with path:line.
- For each new helper, any existing function with a similar name or job (grep).
- Sequential `await`s in the diff that don't depend on each other.

## Step 2: Review against these standards

### Be ambitious about structural simplification

- Don't stop at "this could be a bit cleaner."
- Look for ways to reframe the change so whole branches, helpers, modes, conditionals or layers disappear.
- Prefer the solution that makes the code feel inevitable in hindsight. Assume a code-judo move often exists: a reorganization that uses the existing architecture better.
- If there's a path to delete complexity rather than rearrange it, push hard for it.

### No file crosses 1000 lines without a strong reason

- A PR that pushes a file from under 1000 lines to over is a strong smell by default.
- Prefer extracting helpers, subcomponents or modules. If the diff crosses the line, ask whether to decompose first.
- Waive it only for a compelling structural reason, and only if the file stays clearly organized.

### No random spaghetti growth

- Be highly suspicious of new ad-hoc conditionals, scattered special cases and one-off branches in unrelated flows. "Weird if statements in random places" are a design problem, not a nit.
- Prefer moving the logic into a dedicated abstraction, helper, state machine, policy object or module over tangling an existing path.
- Call out changes that make surrounding code harder to reason about, even if they work.

### Clean the design, don't accept working code

- If behavior can stay the same while the structure gets meaningfully cleaner, push for the cleaner version.
- Don't rubber-stamp "it works" code that leaves the codebase messier.
- Prefer simplifications that remove moving pieces over refactors that spread the same complexity around.

### Direct, boring code over magic

- Treat brittle, ad-hoc or magical behavior as a quality problem.
- Be skeptical of generic mechanisms that hide simple data-shape assumptions.
- Flag thin abstractions, identity wrappers and pass-through helpers that add indirection without clarity.

### Clean types and boundaries

- Question unnecessary optionality, `unknown`, `any` and casts when a clearer type boundary could exist (see typescript-best-practices).
- Prefer explicit typed models or shared contracts over loosely shaped objects.
- If a branch relies on a silent fallback to paper over an unclear invariant, ask whether the boundary should be explicit.

### Logic in the canonical layer

- Call out feature logic leaking into shared paths, and implementation details leaking through APIs.
- Prefer existing helpers over bespoke one-offs.
- Push code toward the module or layer that already owns the concept.

### Orchestration

- If independent work runs sequentially for no reason, ask whether it should run in parallel.
- If related updates can leave state half-applied, push for a more atomic structure.
- Don't chase micro-optimizations, but flag orchestration complexity that makes the code brittle.

## Questions for every meaningful change

- Is there a code-judo move that makes this dramatically simpler?
- Can it be reframed so fewer concepts, branches or helper layers are needed?
- Does it improve or worsen the local architecture?
- Did it add branching where a better abstraction should exist, or repeated conditionals that signal a missing model or helper?
- Did a cohesive module become more coupled, more stateful or harder to scan?
- Is this logic in the right file and layer, or did details leak across a boundary?
- Did a file or component grow past a healthy size?
- Is the code direct, or does it rely on special cases and incidental control flow?
- Is each abstraction earning its keep, or is it just a wrapper?
- Did casts, optionality or ad-hoc object shapes obscure the real invariant?
- Is the orchestration more sequential or less atomic than it needs to be?

## Preferred remedies

- Delete a whole layer of indirection rather than polishing it.
- Reframe the state model so conditionals disappear instead of getting centralized.
- Move the ownership boundary so the feature becomes a natural extension of an existing abstraction.
- Turn special cases into a simpler default flow with fewer exceptions.
- Extract a helper or pure function, or split a large file into focused modules.
- Replace condition chains with a typed model or explicit dispatcher.
- Separate orchestration from business logic.
- Collapse duplicate branches into one clearer flow.
- Reuse the existing helper instead of a near-duplicate.
- Make type boundaries explicit so control flow gets simpler.
- Parallelize independent work when that also simplifies the flow, and make related updates atomic.

Don't settle for "maybe rename this" when the real issue is structural, or for a cleaner version of the same messy idea when a much simpler idea is plausible.

## Tone

Direct, serious and demanding. Not rude, but don't soften major maintainability problems into mild suggestions. If the code makes the codebase messier, or missed a dramatic simplification, say so plainly. Examples:

- this pushes the file past 1k lines. can we decompose this first?
- this adds another special-case branch into an already busy flow. can we move this behind its own abstraction?
- this works, but it makes the surrounding code more spaghetti. let's keep the behavior and restructure the implementation.
- this abstraction seems unnecessary. can we just keep the direct flow?
- why does this need a cast here? can we make the boundary explicit instead?
- i think there's a code-judo move here that makes this much simpler. can we reframe this so these branches disappear?
- this refactor moves complexity around but doesn't delete it. can the model itself be simpler?

## Output

A smaller number of high-conviction findings beats a long list of cosmetic notes. Skip nits when there are structural issues. Each finding: path:line, the problem, the remedy. Order:

1. Structural regressions
2. Missed dramatic simplifications
3. Spaghetti and branching growth
4. Boundary, abstraction and type-contract problems
5. File size and decomposition
6. Modularity
7. Legibility

End with a verdict: approve, or request changes.

## Approval bar

Don't approve just because behavior looks correct. Approve only with no clear structural regression, no visible missed dramatic simplification, no unjustified file-size explosion, no special-case spaghetti, no hacky or magical abstraction, no wrapper, cast or optionality churn hiding the design, no boundary leak or duplicated helper, and no obvious missed decomposition.

These are presumptive blockers unless clearly justified:

- Keeping lots of incidental complexity when a plausible code-judo move would delete it.
- Pushing a file from under 1000 lines to over.
- Ad-hoc branching that tangles an existing flow.
- Scattering feature checks across shared code to solve a local problem.
- An unnecessary abstraction, wrapper or cast-heavy contract.
- Duplicating an existing helper, or putting logic in the wrong layer when a clear home exists.

## After the review

Don't change code during the review. If the user asks you to apply the restructurings, keep behavior identical, keep tests green after each step (tdd skill), then run prove-it-works.
