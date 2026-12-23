# Penciled

A student calendar PWA for phone and laptop, live at https://penciledd.vercel.app (Vercel deploys every push to `main`). Read `PRD.md` before building a feature. `DECISIONS.md` explains why things work the way they do, including the product rules; add an entry when you make a choice someone would otherwise undo. `REVIEW.md` says what a review looks for. Setup and production details are in `docs/development.md`.

## Commands

Needs Node 22 and Docker.

```sh
npm ci
npm run db:start      # local Supabase in Docker
npm run env:local     # writes .env from local Supabase (leaves an existing one alone)
npm run db:reset      # migrations + seed; also restores the seed after tests
npm run dev           # http://localhost:5173, dev@penciled.local / password123
npm run check         # scripts/check.sh: typecheck, lint, unit + integration tests, build
npm run test:e2e      # Playwright, phone + laptop (`npm run e2e:install` once; `-- -g "name"` for one)
npm run screenshots   # main screens into screenshots/ (SCREENSHOT_DIR=screenshots/before to pick the folder)
```

To run the app and check a change end to end, use the `verify` skill. New skills go in `.claude/skills/<name>/SKILL.md` (see `.claude/skills/README.md`).

## Rules

- $0 only: no paid service or paid tier. Penciled runs on the free Vercel, Supabase and Gemini plans.
- Every user-owned row has a `user_id`, and every table has RLS scoped to `auth.uid()`. The worst bug here is one user seeing another's data.
- Grant table privileges explicitly in each migration, `service_role` included. Hosted Supabase doesn't add them, so a migration that works locally can fail in production.
- Change the schema only with `supabase migration new`, and keep it backward compatible (add first, drop later). Production applies migrations before the new code is live, so the old code briefly runs on the new schema.
- Store times as UTC `timestamptz` and render them in the user's timezone (default America/New_York; weeks start Sunday). Coursework at 11:59pm and recurrence across daylight-saving changes are where this breaks.
- Classes are stored as recurring patterns, not one row per meeting, so an edit changes every meeting at once. Completion is the per-occurrence exception.
- Canvas and syllabus imports go to the Inbox for review, never straight onto the calendar, because students must approve what lands there. Quick adds write right away and can be undone.
- Secrets stay on the server. Canvas feed links are encrypted at rest. Quick-add and ICS tokens are stored hashed and can be reset. Only `VITE_` env vars reach the browser, so a secret never gets that prefix. The service-role key is used only in `server/`.
- Relative imports in `api/`, `server/` and `shared/` end in `.js`. Vercel runs them with Node's ESM loader, and without the extension every endpoint crashes in production while local dev still works.
- Popups and pages show only the fields that are filled, so a sheet stays short on a phone.
- Everything must work in an iPhone Home Screen PWA and in a laptop browser. Students use it from the Home Screen, and iOS gives push only there.
- Prefer fewer screens: the calendar is the app, and everything else is one tap away from it.
- Prefer fewer dependencies: a library for a few lines is more to update and ship to a phone.
- With every change, add or update a test that fails without it. Never skip or weaken a test to get green.

## Look and design work

- The look is hand-drawn: pencil on paper, from the logo. Where a design skill's defaults conflict with that (cream paper, rounded type, one yellow), Penciled's look wins.
- Use the user's art itself, cut out of their file (`npm run icons` reads `design/Polished Penciled Logo on Cream.png`). Never trace or redraw it.
- Mock both light and dark themes. Hand mockups over as a link the user can open (a private artifact), not as a file in a folder. Loop animations so they play without a click.
- Don't add suggestion chips or live "what I think you typed" previews unless asked.
- frontend-design: for app UI.
- design-taste-frontend (local only): for landing and marketing pages.
- web-design-guidelines: run it as an accessibility and UX audit before a UI change ships.
- ponytail: keep the scope and the diff small.

## Git and PRs

- Branch from `origin/main`, named by "Branch and PR names" below. Changes reach `main` through PRs; CI runs the `check` job on each one.
- The only branches are `main` and one feature branch per task. Don't create any other branch, even a scratch one; use a detached worktree (`git worktree add --detach`) instead. GitHub deletes a PR's branch when it merges; then delete it locally with `git branch -d`.
- Commits are one-line Conventional Commits, for example `fix(calendar): keep 11:59pm work on its day`.
- PRs follow "Pull requests" below. The title is the commit line.
- Commits and PRs never credit Claude.
- If `pr-sync.yml` rebased your branch, run `git pull --rebase` before you push again.
- For parallel sessions, use one worktree and one branch per task, and give each worktree its own ports (`npm run dev -- --port 5180`, `E2E_PORT=5181 npm run test:e2e`). Worktrees share one local Supabase and the dev user's data, so only one at a time runs e2e or integration tests.

## Branch and PR names

- Branch: `<type>/<area>-<what-changed>`, lowercase kebab-case, at most 5 words after the slash.
- PR title: `<type>(<area>): <what changed>`, lowercase after the colon, at most 60 characters.
- type: feat, fix, refactor, perf, test, docs, chore.
- area: the feature folder the change mostly touches (e.g. calendar, quick-add, canvas-sync, auth, ui).
- Say what broadly changed for the app, not how. Never: update, changes, misc, wip, final, a bare ticket number.
- If the work drifted from the branch name, rename it with `git branch -m` before opening the PR.
- Commits use the same `<type>(<area>): ...` form.

## Pull requests

Every change ships as a PR from its own branch. Never push to main.

### Before opening

1. Name the branch and PR title by the rules in "Branch and PR names". If the work drifted, rename the branch with `git branch -m`.
2. Rebase on `origin/main`. Resolve conflicts with the fix-merge-conflicts skill.
3. Run prove-it-works on every changed flow. Don't open a PR for work you haven't seen running.
4. Run unslop on the diff. No comments in code.

### Body

Write the body to `.pr-assets/<branch>/body.md`. Fill `.github/pull_request_template.md` in its order and delete its HTML comments:

- Bold title: the whole change in plain words, 12 words or fewer.
- Summary: 2 to 3 sentences on what changed. No file lists.
- What happens now: 2 to 4 short bullets on the new behavior, from the user's side.
- Impact: 2 to 4 short bullets on users, data or schema, performance, and risks or follow-ups.
- Proof: always last. Remove any part that doesn't apply. Never claim a check you didn't run.

Apply unslop's prose rules to the body.

### Proof

Screenshots and videos: whenever the change has anything visible, attach the screenshots and recordings prove-it-works saved in `.pr-assets/<branch>/`, at phone and laptop sizes. Use `gh` 2.99.0 or later (`gh --version`). In the body, reference each file by its local path, for example `![Quick-add on phone](.pr-assets/<branch>/quick-add-phone.png)`, and pass the exact same path to `--attach`. gh uploads the file and rewrites the path to the uploaded URL. A video renders as a player only when its reference is alone in its paragraph.

Walkthrough artifact: you can create Claude artifacts from Claude Code. When the change has animations or produced several options to choose from, create an interactive PR walkthrough artifact that shows every option and animation, labeled, and put its URL under Proof as `[View all options and animations](<url>)`. Do this yourself before opening the PR. Don't ask the user to do it.

### Open it

Run `git push -u origin HEAD`, then:

`gh pr create --base main --title "<title>" --body-file .pr-assets/<branch>/body.md --attach <file> --attach <file>`

Use one `--attach` per screenshot or video. The same file can't be attached twice. Reply with the PR URL only.

### Don't

- Merge your own PR.
- Force-push anything except your own branch after a rebase, and then only with `--force-with-lease`.
- Commit `.pr-assets/`. It's in `.gitignore`.

## Workflows

Match each request to a workflow and follow its file from start to finish, even when the user doesn't type the slash command:

- A new feature or capability: .claude/commands/feature.md
- A bug, error, or something that broke: .claude/commands/fix.md
- A new screen, visual design, restyle or animation: .claude/commands/design.md
- "Review this" or "is this ready to merge": .claude/commands/merge-review.md
- "Open a PR" or "ship it" for finished work: .claude/skills/open-pr/SKILL.md

Questions, explanations and one-line edits don't need a workflow. Answer or make the change directly.

A workflow ends with an open PR. Never merge it.

`/ship` and `/review` already belong to Claude Code's bundled skills, so the project's versions are `/open-pr` and `/merge-review`.
