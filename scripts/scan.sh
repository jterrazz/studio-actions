#!/usr/bin/env bash
# invariant: preserve the image metadata for CycloneDX and append the lock's
# package graph before the shared severity gate and the signature.
set -euo pipefail
image=$1
shift
scanner="$RUNNER_TEMP/trivy"
args=(--quiet --scanners vuln --severity 'CRITICAL,HIGH' --format json --list-all-pkgs "$@")
"$scanner" image "${args[@]}" --output "$RUNNER_TEMP/image.json" "$image"
report="$RUNNER_TEMP/trivy.json"
if [[ -z ${ENTRY:-} && ! -f bun.lock ]] && ! grep -Eq -- '(--compile|bun[[:space:]]+compile)' "${DOCKERFILE:-Dockerfile}" 2>/dev/null; then
  cp "$RUNNER_TEMP/image.json" "$report"
  exit 0
fi
locks=()
for lock in bun.lock package-lock.json; do
  if [[ -f $lock && ! -L $lock ]]; then locks+=("$lock"); fi
done
if [[ ${#locks[@]} != 1 ]]; then
  echo '::error::Compiled images require exactly one root bun.lock or package-lock.json' >&2
  exit 1
fi
lock=${locks[0]}
"$scanner" fs "${args[@]}" --include-dev-deps --output "$RUNNER_TEMP/dependencies.json" "$lock"
node "$(dirname "$0")/lock-coverage.mjs" "$lock" "$RUNNER_TEMP/dependencies.json"
jq -s '.[0].Results += .[1].Results | .[0]' "$RUNNER_TEMP/image.json" "$RUNNER_TEMP/dependencies.json" > "$report"
