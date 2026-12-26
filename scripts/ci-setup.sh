#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

hash() { xargs sha256sum | sha256sum | cut -c1-16; }

case "${1:-}" in
  key)
    files=$(printf '%s\n' .node-version package.json package-lock.json .github/actions/setup/action.yml scripts/{ci-setup.sh,playwright.mjs} | hash)
    echo "modules=modules-${ImageOS:-linux}-node$(cat .node-version)-$files" >> "$GITHUB_OUTPUT"
    ;;
  modules)
    npm ci
    npm run e2e:install -- --only-shell
    ;;
  ready)
    npm run db:start
    npm run --silent env:local
    npm run db:reset
    if ldd node_modules/playwright-core/.local-browsers/chromium_headless_shell-*/*/chrome-headless-shell | grep 'not found'; then
      npx playwright install-deps chromium
    fi
    ;;
esac
