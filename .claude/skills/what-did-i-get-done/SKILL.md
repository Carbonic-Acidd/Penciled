---
name: what-did-i-get-done
description: Summarizes the user's own commits into a short status update, for the current branch, this session, or a time period such as yesterday or last week. Use for /what-did-i-get-done, "what did I get done", a recap, a standup update, or a summary of recent work.
---

# What did I get done

## Scope

Pick the window from $ARGUMENTS or the request:

- No period given: this branch, meaning commits not on main (`origin/main..HEAD`).
- "This session": commits created during this conversation. If you can't tell which those are, use commits since midnight today and say so.
- A time period ("yesterday", "last 3 days", "last week"): resolve it to concrete dates first.

## Workflow

1. Get the author: `git config user.email`.
2. List commits: `git log --author=<email> --no-merges --date=short --format='%h %ad %s'`, plus `origin/main..HEAD` for the branch, or `--branches --since=<start> --until=<end>` for a time period.
3. Exclude merge commits and uncommitted changes.
4. When a commit message is vague ("fix", "wip", "updates"), read its diff (`git show --stat <hash>`, then the relevant hunks) and describe what actually changed.
5. Synthesize the most important shipped changes into a status update.

For more than about 30 commits, hand step 4 to a haiku subagent that returns one functional line per commit with its hash. You write the summary.

## Guardrails

- Extremely concise and information-dense.
- Prioritize substantial behavior or architecture changes.
- Omit cosmetic-only changes: formatting, imports, minor renames.
- Don't infer intent or motivation. Describe what the changes do.
- Follow the unslop prose rules.

## Output

- One short summary suitable for a status update.
- The real scope used: the branch name, or the exact date range.
- Optional: 2 to 5 bullets for major changes only, each with its commit hash.
