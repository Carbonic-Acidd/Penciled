#!/usr/bin/env bash
# Typecheck, lint, unit + integration tests and build. Runs every check, then lists what failed.
# Works from a fresh clone (Ubuntu, Git Bash). E2E stays in CI: npm run test:e2e.
cd "$(dirname "$0")/.." || exit 1
failed=()
run() { local label=$1; shift; echo "== $label"; "$@" || failed+=("$label"); }

[ -d node_modules ] || run "npm ci" npm ci
# Needs Docker. Only the services the app and tests use, and only if Supabase isn't already up.
npx supabase status >/dev/null 2>&1 ||
  run "supabase start" npx supabase start -x studio,imgproxy,mailpit,edge-runtime,logflare,vector,supavisor,postgres-meta
[ -f .env ] || run ".env from local Supabase" npm run --silent env:local
run typecheck npm run --silent typecheck
run lint npm run --silent lint
run "unit + integration tests" npm test --silent
run build npm run --silent build

if [ ${#failed[@]} -gt 0 ]; then
  printf 'FAILED:\n'; printf '  - %s\n' "${failed[@]}"
  exit 1
fi
echo "All checks passed."
