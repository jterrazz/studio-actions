#!/usr/bin/env bash
# hazard: a shallow checkout, missing base or non-PR event must never suppress a gate.
set -euo pipefail
code=true mutation=true scan=true alerts=true
if [[ -n ${BASE:-} ]] && git cat-file -e "$BASE^{commit}" 2>/dev/null; then
  diff=$(mktemp)
  trap 'rm -f "$diff"' EXIT
  # invariant: count both sides of renames, even a source moved into the manual.
  git diff --no-renames --name-only -z "$BASE" HEAD > "$diff"
  code=false mutation=false scan=false alerts=false
  while IFS= read -r -d '' path; do
    case "$path" in
      docs/*) continue ;;
      *.md) [[ $path == */* ]] || continue ;;
    esac
    code=true
    case "$path" in
      .github/*|.infrastructure/*|Dockerfile|.dockerignore|renovate.json) ;;
      *) mutation=true ;;
    esac
    case "$path" in
      .github/*|actions/scan-image/*|actions/build-image/*|tests/compiled.sh|scripts/*|tests/fixtures/*) scan=true ;;
    esac
    case "$path" in
      .github/*|.infrastructure/*) alerts=true ;;
    esac
  done < "$diff"
fi
printf 'code=%s\nmutation=%s\nscan=%s\nalerts=%s\n' "$code" "$mutation" "$scan" "$alerts"
