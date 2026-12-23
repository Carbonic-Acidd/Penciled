---
description: Review the current branch hard before merging. Adversarial review and thermo-nuclear quality review in parallel, one verdict, no code changes.
argument-hint: [base branch, default main]
---

# /merge-review

Review `git diff <base>...HEAD`, where base is $ARGUMENTS, or origin/main if empty.

Run both at the same time:

- .claude/skills/interrogate/SKILL.md for correctness, security, design and tests.
- .claude/skills/thermo-nuclear-code-quality-review/SKILL.md for structure and maintainability.

Merge them into one verdict. Findings both reviews raised come first. Then Act on (with which review raised it), Consider, Noted and Dismissed, and finally the thermo-nuclear approve or request-changes line.

Don't change code. End by asking whether to apply the Act on items.
