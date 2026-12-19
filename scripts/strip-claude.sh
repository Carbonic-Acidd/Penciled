#!/usr/bin/env bash
# Rewrites commits so Claude isn't credited: Claude-authored commits become yours, and Claude
# trailers/footers leave the messages. Usage: scripts/strip-claude.sh [rev-list args]  (default: origin/main..HEAD)
# Then: git push --force-with-lease
set -euo pipefail
NAME=$(git config user.name) EMAIL=$(git config user.email)
export NAME EMAIL FILTER_BRANCH_SQUELCH_WARNING=1
git filter-branch -f --env-filter '
  if [ "$GIT_AUTHOR_EMAIL" = noreply@anthropic.com ]; then export GIT_AUTHOR_NAME="$NAME" GIT_AUTHOR_EMAIL="$EMAIL"; fi
  if [ "$GIT_COMMITTER_EMAIL" = noreply@anthropic.com ]; then export GIT_COMMITTER_NAME="$NAME" GIT_COMMITTER_EMAIL="$EMAIL"; fi
' --msg-filter 'grep -v -i -E "^(co-authored-by:.*(claude|anthropic)|claude-session:)|claude\.ai/|generated (by|with) .*claude" | git stripspace' -- "${@:-origin/main..HEAD}"
