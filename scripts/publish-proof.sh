#!/usr/bin/env bash
# Uploads PR screenshots to the `pr-proof` branch (images only, never merged into main) and prints
# Markdown to embed them in the PR body. Uses a temporary index: your checkout and branch are untouched.
#
#   scripts/publish-proof.sh <name> <dir>
#   scripts/publish-proof.sh fix-week-overlap screenshots      # uploads screenshots/**/*.png under fix-week-overlap/
#
# Prints one line per image: ![before/mobile-month](https://github.com/<owner>/<repo>/blob/pr-proof/<name>/before/mobile-month.png?raw=true)
set -euo pipefail

name=${1:?usage: publish-proof.sh <name> <dir>}
dir=${2:?usage: publish-proof.sh <name> <dir>}
dir=${dir%/}
# owner/repo from the origin URL (https, ssh or a proxied URL): its last two path segments.
slug=$(git remote get-url origin | sed -E 's#/*$##; s#\.git$##; s#.*[:/]([^/:]+/[^/]+)$#\1#')

files=()
while IFS= read -r f; do files+=("$f"); done < <(find "$dir" -type f -name '*.png' | sort)
if [ ${#files[@]} -eq 0 ]; then echo "No .png files under $dir" >&2; exit 1; fi

parent=
if git ls-remote --exit-code --heads origin pr-proof >/dev/null; then
  git fetch -q origin pr-proof
  parent=$(git rev-parse FETCH_HEAD)
fi

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_INDEX_FILE="$tmp/index"
if [ -n "$parent" ]; then git read-tree "$parent"; else git read-tree --empty; fi

# Vercel builds every branch it sees; this branch has nothing to build.
vercel=$(printf '{ "git": { "deploymentEnabled": false } }\n' | git hash-object -w --stdin)
git update-index --add --cacheinfo "100644,$vercel,vercel.json"
for f in "${files[@]}"; do
  blob=$(git hash-object -w "$f")
  git update-index --add --cacheinfo "100644,$blob,$name/${f#"$dir"/}"
done

tree=$(git write-tree)
commit=$(git commit-tree "$tree" ${parent:+-p "$parent"} -m "proof: $name")
git push -q origin "$commit:refs/heads/pr-proof"

for f in "${files[@]}"; do
  rel=${f#"$dir"/}
  echo "![${rel%.png}](https://github.com/$slug/blob/pr-proof/$name/$rel?raw=true)"
done
