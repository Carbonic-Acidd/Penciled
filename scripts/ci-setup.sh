#!/usr/bin/env bash
set -euo pipefail
PS4='+$EPOCHREALTIME '; set -x
cd "$(dirname "$0")/.."

snapshot="$HOME/supabase-snapshot"
restoring="${RUNNER_TEMP:?}/supabase-restore"
docker_root=/var/lib/docker

docker_in_memory() {
  sudo systemctl stop docker.socket docker
  if mountpoint -q "$docker_root"; then sudo umount "$docker_root"; fi
  sudo mount -t tmpfs -o size=8g tmpfs "$docker_root"
}

all_healthy() {
  local states
  states=$(docker ps -a --format '{{.Status}}')
  grep -q '(healthy)' <<<"$states" &&
    ! grep -vq '^Up' <<<"$states" &&
    ! grep -qE 'starting|unhealthy' <<<"$states" &&
    curl -sf -o /dev/null http://127.0.0.1:54321/auth/v1/health
}

restore() {
  docker_in_memory
  if [ -d "$snapshot" ]; then
    printf '%s\0' "$snapshot"/*.tar.zst |
      xargs -0 -n1 -P4 sudo tar --xattrs --xattrs-include='*' --numeric-owner -C "$docker_root" -I zstd -xf
  fi
  sudo systemctl start docker
}

running_snapshot() {
  [ -d "$snapshot" ] && [ "$(cat "$restoring.exit")" = 0 ] || return 1
  for _ in $(seq 300); do
    if all_healthy; then
      docker exec -i supabase_db_penciled psql -q -v ON_ERROR_STOP=1 -U postgres postgres < supabase/seed.sql
      return
    fi
    sleep 0.1
  done
  return 1
}

start_fresh() {
  if [ -d "$snapshot" ]; then
    docker_in_memory
    sudo systemctl start docker
  fi
  npx supabase start -x studio,imgproxy,mailpit,edge-runtime,logflare,vector,supavisor,postgres-meta
}

case "$1" in
  keys)
    image="${ImageOS:-linux}-$(docker version -f '{{.Server.Version}}')"
    cli=$(jq -r '.packages["node_modules/supabase"].version' package-lock.json)
    schema=$(cat scripts/ci-setup.sh supabase/config.jsonc supabase/migrations/*.sql | sha256sum | cut -c1-16)
    modules=$(cat scripts/ci-setup.sh package-lock.json | sha256sum | cut -c1-16)
    echo "database=supabase-$image-$cli-$schema" >> "$GITHUB_OUTPUT"
    echo "modules=modules-${ImageOS:-linux}-node22-$modules" >> "$GITHUB_OUTPUT"
    ;;
  modules)
    npm ci
    npm run e2e:install -- --only-shell
    ;;
  restore)
    { code=0; restore || code=$?; echo "$code" > "$restoring.exit"; } > "$restoring.log" 2>&1 &
    echo $! > "$restoring.pid"
    ;;
  ready)
    tail --pid="$(cat "$restoring.pid")" -f /dev/null
    cat "$restoring.log"
    running_snapshot || start_fresh
    npm run --silent env:local
    if ldd node_modules/playwright-core/.local-browsers/chromium_headless_shell-*/*/chrome-headless-shell | grep 'not found'; then
      npx playwright install-deps chromium
    fi
    ;;
  snapshot)
    : > supabase/seed.sql
    docker_in_memory
    sudo systemctl start docker
    start_fresh
    sudo systemctl stop docker.socket docker
    mkdir -p "$snapshot"
    pack() { sudo tar --xattrs --xattrs-include='*' --numeric-owner -C "$docker_root" -I 'zstd -T0 -9' -cf "$snapshot/$1.tar.zst" "${@:2}"; }
    pack state --exclude='./overlay2/*' .
    sudo sh -c "cd $docker_root && du -s overlay2/*" | sort -rn |
      awk -v dir="$RUNNER_TEMP" '{ print "./" $2 > (dir "/layers" NR % 3) }'
    for part in 0 1 2; do pack "layers$part" -T "$RUNNER_TEMP/layers$part"; done
    ;;
esac
