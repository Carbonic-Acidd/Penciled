---
name: open-pr
description: Opens a PR for the current branch with checks, uniform naming, the PR template, attached screenshots and video and an artifact link for UI changes, by the "Pull requests" steps in CLAUDE.md. Use for /open-pr, "open a PR", or "ship it" for finished work.
disable-model-invocation: true
---

# Open a PR

Ship the current branch by "Pull requests" in CLAUDE.md, from "Before opening" to "Open it". The body follows `.github/pull_request_template.md`.

If prove-it-works and unslop haven't passed on the current commit, run them first. Open it as a draft so CI runs while you write the body, as "Open it" describes. Merge it only if the user asks. Reply with the PR URL only.
