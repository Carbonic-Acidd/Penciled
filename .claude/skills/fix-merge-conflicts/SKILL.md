---
name: fix-merge-conflicts
description: Resolves git merge or rebase conflicts without interactive tools, keeping both sides' changes where safe, then validates build and tests and finalizes the merge or rebase. Use when a merge, rebase or pull stops on conflicts, when a PR reports it can't merge cleanly, or on /fix-merge-conflicts.
---

# Fix merge conflicts

Get a conflicted branch to a buildable, tested state with minimal, correctness-first edits.

## Workflow

1. Detect. List conflicted files from `git status` and confirm with a search for conflict markers. Note whether this is a merge or a rebase. In a rebase, "ours" is the branch you're rebasing onto and "theirs" is your own commit. Say which is which before editing.
2. Understand each side. For each file, read both versions and the commits that made them (`git log --merge --oneline -- <file>`). Write one line per side on what it was trying to do.
3. Resolve with minimal edits.
   - Prefer keeping both sides when safe.
   - Otherwise choose the variant that compiles and keeps public behavior stable.
   - If that choice drops a behavior one side added, list it under "Dropped behavior" in the output.
4. Handle special files.
   - Lockfiles: take main's version, then run the package manager's install to regenerate it. Never hand-edit.
   - Supabase migrations: never edit a migration that's already on main. If both sides added migrations, rename yours to a later timestamp so they run in order.
   - Generated types: regenerate after resolving. Don't merge them by hand.
   - Import lists and index files: keep the union, then remove unused imports.
5. Validate.
   - No conflict markers left: `git diff --check`, plus a search for lines starting with `<<<<<<<`, `=======` or `>>>>>>>`.
   - Typecheck, lint and the relevant tests. Send the full suite to a haiku subagent that reports only failures.
   - If a resolution changed user-facing behavior, run prove-it-works on that flow.
6. Finalize. Stage the resolved files. For a merge, commit with the default merge message. For a rebase, run `GIT_EDITOR=true git rebase --continue`, and go back to step 1 if the next commit conflicts.

## Guardrails

- Keep changes minimal and readable. No broad refactors while resolving.
- Leave no conflict markers in any file.
- Don't use interactive tools (git mergetool, git rebase -i, editor prompts).
- Never run `git rebase --skip`. It silently drops a commit.
- Don't push or tag.

## Output

- Files resolved, one line each: what each side wanted and what you kept.
- Notable resolution choices, including any dropped behavior.
- Build and test outcome.
