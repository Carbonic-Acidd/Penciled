#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."

snapshot="$HOME/supabase-snapshot"
restoring="${RUNNER_TEMP:?}/supabase-restore"
docker_root=/var/lib/docker
unused=$(sed -n 's/.*supabase start -x \([^ ]*\).*/\1/p' scripts/check.sh)
services=(auth db kong realtime rest storage)

hash() { xargs sha256sum | sha256sum | cut -c1-16; }

start_docker_in_memory() {
  sudo systemctl stop docker.socket docker
  if mountpoint -q "$docker_root"; then sudo umount "$docker_root"; fi
  sudo mount -t tmpfs -o size=8g tmpfs "$docker_root"
  if [ "${1:-}" = snapshot ] && ! unpack; then return 1; fi
  sudo systemctl start docker
}

pack() {
  sudo tar --xattrs --xattrs-include='*' --numeric-owner -C "$docker_root" -I 'zstd -T0 -9' -cf "$snapshot/$1.tar.zst" "${@:2}"
}

unpack() {
  printf '%s\0' "$snapshot"/*.tar.zst |
    xargs -0 -n1 -P4 sudo tar --xattrs --xattrs-include='*' --numeric-owner -C "$docker_root" -I zstd -xf
}

all_healthy() {
  local states service
  states=$(docker ps -a --format '{{.Names}} {{.Status}}')
  for service in "${services[@]}"; do
    grep -q "^supabase_${service}_penciled Up " <<<"$states" || return 1
  done
  ! grep -qE 'starting|unhealthy|Restarting|Exited' <<<"$states" &&
    curl -sf -o /dev/null http://127.0.0.1:54321/auth/v1/health &&
    curl -sf -o /dev/null http://127.0.0.1:54321/rest-admin/v1/ready
}

only_known_seed() {
  node -e '
    const { parseConfigFileTextToJson } = require("typescript");
    const file = "supabase/config.jsonc";
    const seed = parseConfigFileTextToJson(file, fs.readFileSync(file, "utf8")).config?.db?.seed;
    if (seed?.enabled !== true || JSON.stringify(seed.sql_paths) !== JSON.stringify(["./seed.sql"])) {
      console.error(`CI seeds its database from supabase/seed.sql only, but ${file} has ${JSON.stringify(seed)}. Change scripts/ci-setup.sh to match.`);
      process.exit(1);
    }'
}

use_snapshot() {
  [ -d "$snapshot" ] && [ "$(cat "$restoring.exit")" = 0 ] || return 1
  npm run --silent env:local &
  local env=$!
  for _ in $(seq 300); do
    if all_healthy; then
      wait "$env" && docker exec -i supabase_db_penciled psql -q -v ON_ERROR_STOP=1 -U postgres postgres < supabase/seed.sql
      return
    fi
    sleep 0.1
  done
  return 1
}

start_fresh() {
  if [ -d "$snapshot" ]; then start_docker_in_memory; fi
  npx supabase start -x "$unused"
}

case "${1:-}" in
  keys)
    image="${ImageOS:-linux}"
    docker=$(docker version -f '{{.Server.Version}}')
    cli=$(node -p 'require("./package-lock.json").packages["node_modules/supabase"].version')
    schema=$(find supabase scripts/{ci-setup,check}.sh -type f ! -path supabase/seed.sql ! -path 'supabase/.*' | sort | hash)
    modules=$(printf '%s\n' .node-version package.json package-lock.json .github/actions/setup/action.yml scripts/{ci-setup.sh,playwright.mjs} | hash)
    echo "database=supabase-$image-$docker-$cli-$schema" >> "$GITHUB_OUTPUT"
    echo "modules=modules-$image-node$(cat .node-version)-$modules" >> "$GITHUB_OUTPUT"
    ;;
  modules)
    npm ci
    npm run e2e:install -- --only-shell
    ;;
  restore)
    {
      code=0
      start_docker_in_memory "$([ -d "$snapshot" ] && echo snapshot)" || code=$?
      echo "$code" > "$restoring.exit"
    } > "$restoring.log" 2>&1 &
    echo $! > "$restoring.pid"
    ;;
  ready)
    only_known_seed
    tail -s 0.1 --pid="$(cat "$restoring.pid")" -f /dev/null
    cat "$restoring.log"
    use_snapshot || start_fresh
    [ -f .env ] || npm run --silent env:local
    if ldd node_modules/playwright-core/.local-browsers/chromium_headless_shell-*/*/chrome-headless-shell | grep 'not found'; then
      npx playwright install-deps chromium
    fi
    ;;
  snapshot)
    only_known_seed
    : > supabase/seed.sql
    start_docker_in_memory
    start_fresh
    sudo systemctl stop docker.socket docker
    mkdir "$snapshot"
    pack state --exclude='./overlay2/*' .
    sudo sh -c "cd $docker_root && du -s overlay2/*" | sort -rn |
      awk -v dir="$RUNNER_TEMP" '{ print "./" $2 > (dir "/layers" NR % 3) }'
    for part in 0 1 2; do pack "layers$part" -T "$RUNNER_TEMP/layers$part"; done
    ;;
esac
