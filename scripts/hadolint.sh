#!/usr/bin/env bash
# invariant: a warning or error blocks the image. An unavailable linter fails the gate too.
# hazard: the binary, pinned by version and checksum, as Trivy is: nothing can move under it.
set -euo pipefail
dockerfile="$1"
version="2.15.1"
sha256="f6198ef8090f404dbb771abfee086eb8c48ac177f30da7fd3510aca35b344b5d"
arch=arm64
if [[ $(uname -m) == x86_64 ]]; then
  arch=x86_64
  sha256=c7187db94eeeeca956519a6af171adc31453941a1e777961f6e680f697c8c507
fi
bin="$RUNNER_TEMP/hadolint-$version"
if [ ! -x "$bin" ]; then
  curl -fsSL -o "$bin" "https://github.com/hadolint/hadolint/releases/download/v${version}/hadolint-linux-$arch"
  echo "${sha256}  $bin" | sha256sum --check --quiet
  chmod +x "$bin"
fi
status=0
findings=$("$bin" --failure-threshold warning --format json "$dockerfile") || status=$?
findings=$(jq -ce 'map(select(.level == "warning" or .level == "error" or .level == "style"))' <<< "$findings")
# outside: an annotation names its file from the repository's root, not the working directory.
path=$(realpath --relative-to="${GITHUB_WORKSPACE:-.}" "$dockerfile")
jq -r --arg path "$path" \
  '.[] | "::error file=\($path),line=\(.line),title=hadolint \(.code)::\(.message)"' <<< "$findings"
count=$(jq 'length' <<< "$findings")
if [ "$count" -eq 0 ]; then
  echo "hadolint: $dockerfile follows every rule"
else
  note="$count warnings"
  if [ "$count" -eq 1 ]; then note="1 warning"; fi
  echo "$note" > "$GATE_NOTE_FILE"
  echo "hadolint: $note in $path, correct before building"
fi
exit "$status"
