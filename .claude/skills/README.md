# Skills

Each folder here is one skill: `.claude/skills/<name>/SKILL.md`, plus any files it needs. Every folder is committed, so cloud sessions get it too. The one exception is `design-taste-frontend`, which stays local (see `.gitignore`). Claude picks a skill by its `description`, and you can always run one by typing `/<name>`.

## Add a skill

```
.claude/skills/<name>/
  SKILL.md        # required: frontmatter + the steps
  scripts/        # optional: shell or node scripts the steps run
  references/     # optional: longer docs the steps link to, read only when needed
```

```markdown
---
name: <name>                     # kebab-case, same as the folder
description: <what it does and when to use it, in words a request would contain>
disable-model-invocation: true   # optional: only you start it (for steps that push, deploy or delete)
---

# <Title>

1. ...
```

To draft one and test whether it triggers, use the `skill-creator` skill.

## Multi-step skills (pipelines)

`verify` is the model: numbered sections, each with the exact commands to run and what counts as done.

- Put each step's command in the skill itself, or in `scripts/` once it grows past a few lines. Steps the hook or CI already run belong in `scripts/check.sh`, not in a skill.
- Say what to do when a step fails: stop and report it, don't work around it.
- A step can hand off to another skill by name (for example "then run the `verify` skill").
- Work against local Supabase and the seeded test users only. The deny rules in `.claude/settings.json` block production deploys and migrations, destructive git commands, and edits to `scripts/check.sh` and the hooks.
- Keep `SKILL.md` short; move long reference material into `references/`.
