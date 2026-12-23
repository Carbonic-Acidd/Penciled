---
name: open-pr
description: Opens a PR for the current branch with checks, uniform naming, the PR template, attached screenshots and the walkthrough artifact, by the "Pull requests" steps in CLAUDE.md. Use for /open-pr, "open a PR", or "ship it" for finished work.
disable-model-invocation: true
---

# Open a PR

Ship the current branch by "Pull requests" in CLAUDE.md, from "Before opening" to "Open it". The body follows `.github/pull_request_template.md`.

If prove-it-works and unslop haven't passed on the current commit, run them first. Never merge the PR. Reply with the PR URL only.
