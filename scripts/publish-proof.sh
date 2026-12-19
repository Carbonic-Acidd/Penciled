#!/usr/bin/env bash
# Uploads PR screenshots to a new secret gist (nothing is added to this repo: no branch, no commit) and
# prints Markdown to embed them in the PR body. GitHub has no API for its drag-and-drop PR image upload.
#
#   scripts/publish-proof.sh <name> <dir>
#   scripts/publish-proof.sh fix-week-overlap screenshots/pr   # uploads screenshots/pr/**/*.png
#
# Prints one line per image: ![before/mobile-month](https://gist.githubusercontent.com/<user>/<id>/raw/before-mobile-month.png)
# Needs gh signed in with the gist scope (`gh auth refresh -s gist`).
set -euo pipefail

name=${1:?usage: publish-proof.sh <name> <dir>}
dir=${2:?usage: publish-proof.sh <name> <dir>}
dir=${dir%/}

files=()
while IFS= read -r f; do files+=("$f"); done < <(find "$dir" -type f -name '*.png' | sort)
if [ ${#files[@]} -eq 0 ]; then echo "No .png files under $dir" >&2; exit 1; fi

user=$(gh api user --jq .login)
# gh gist create takes text files only: start the gist with one, then push the images with git.
url=$(echo "Screenshots for $name" | gh gist create --desc "$name" --filename README.md -)
id=${url##*/}

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
gitgh() { git -C "$tmp/gist" -c credential.helper= -c credential.helper='!gh auth git-credential' "$@"; }
git -c credential.helper= -c credential.helper='!gh auth git-credential' clone -q "https://gist.github.com/$id.git" "$tmp/gist"
for f in "${files[@]}"; do
  rel=${f#"$dir"/}
  cp "$f" "$tmp/gist/${rel//\//-}" # gists have no folders
done
gitgh add -A
gitgh -c user.name="$user" -c user.email="$user@users.noreply.github.com" commit -q -m "$name"
gitgh push -q

for f in "${files[@]}"; do
  rel=${f#"$dir"/}
  echo "![${rel%.png}](https://gist.githubusercontent.com/$user/$id/raw/${rel//\//-})"
done
