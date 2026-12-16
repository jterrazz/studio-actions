#!/usr/bin/env bash
# invariant: the Manifest gate on fixtures: the passing project's manifest renders in each of its
# environments, with its dashboard, its rule group and its `files` source in the render; and every
# unit under fixtures/units is refused, in words that name its fault (the `expected` beside it),
# an ungranted host included (against fixtures/grants.yaml).
# Self-test runs it; a laptop does with HELM naming its helm and RUNNER_TEMP a scratch directory.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
gate="$here/../scripts/manifest.sh"
failed=0
# invariant: the fixtures' hosts are granted by the stand-in, never by studio-infrastructure.
export STUDIO_GRANTS="${STUDIO_GRANTS:-$here/fixtures/grants.yaml}"

passing="$here/fixtures/projects/passing/.infrastructure/manifest.yaml"
if "$gate" "$passing" fixture-app; then
  prod="$RUNNER_TEMP/studio-render/fixture-app-prod.yaml" staging="$RUNNER_TEMP/studio-render/fixture-app-staging.yaml"
  for object in fixture-app-dashboard-service fixture-app-alerts fixture-app-files; do
    grep -q "name: $object\$" "$prod" || { echo "✗ prod renders no $object"; failed=1; }
  done
  # invariant: Grafana's objects provision from the primary release alone.
  if grep -q 'name: fixture-app-dashboard-service$' "$staging"; then echo "✗ staging provisions the dashboard too"; failed=1; fi
  grep -q 'fixture-app@sha256:0\{64\}' "$prod" || { echo "✗ prod does not run the image by digest"; failed=1; }
else
  echo "✗ the passing fixture is refused"
  failed=1
fi

# invariant: a production-only app renders once, as <app>-prod.
shared="$here/fixtures/projects/shared/.infrastructure/manifest.yaml"
if "$gate" "$shared" fixture-shared; then
  grep -q '^  namespace: fixture-shared-prod$' "$RUNNER_TEMP/studio-render/fixture-shared-prod.yaml" \
    || { echo "✗ the shared fixture does not render in namespace fixture-shared"; failed=1; }
else
  echo "✗ the shared fixture is refused"
  failed=1
fi

if "$gate" "$passing" another-name > /dev/null; then echo "✗ a manifest deployed under another name is accepted"; failed=1; fi

for unit in "$here"/fixtures/units/*/; do
  name=$(basename "$unit")
  if output=$("$gate" "$unit/manifest.yaml" fixture-app 2>&1); then
    echo "✗ $name is accepted"
    failed=1
  elif ! grep -qF -- "$(cat "$unit/expected")" <<< "$output"; then
    echo "✗ $name is refused, but not for \"$(cat "$unit/expected")\":"
    echo "$output"
    failed=1
  else
    echo "✓ $name is refused"
  fi
done
exit "$failed"
