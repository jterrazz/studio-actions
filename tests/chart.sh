#!/usr/bin/env bash
# invariant: chart_verify (scripts/chart.sh) on archives built here from the pinned commit: the
# honest archive, and one re-serialised by another packager, are taken; an archive with a file
# planted at any depth (templates/tests/, templates/ci/ included, which an exclusion by name once
# let through), one with a file changed, one missing a file, and one with another Chart.yaml are
# refused. Self-test runs it; a laptop does with HELM naming its helm and RUNNER_TEMP a scratch
# directory.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=SCRIPTDIR/../scripts/chart.sh
source "$here/../scripts/chart.sh"
# shellcheck source=SCRIPTDIR/../scripts/helm.sh
source "$here/../scripts/helm.sh"
chart=$(chart_fetch "$RUNNER_TEMP/studio-chart") || exit 1
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failed=0

# invariant: archive <name> <edit> packages the pinned chart, runs <edit> inside it, prints the archive.
archive() {
  local name="$1" edit="$2"
  rm -rf "${work:?}/$name" && mkdir -p "$work/$name"
  "$HELM" package "$chart" --destination "$work/$name" > /dev/null
  tar -xzf "$work/$name"/manifest-*.tgz -C "$work/$name"
  rm "$work/$name"/manifest-*.tgz
  (cd "$work/$name/manifest" && eval "$edit")
  tar -czf "$work/$name.tgz" -C "$work/$name" .
  echo "$work/$name.tgz"
}

expect() {
  local verdict="$1" name="$2" edit="$3" path
  path=$(archive "$name" "$edit")
  if chart_verify "$path" "$chart" 2> /dev/null; then got=taken; else got=refused; fi
  if [ "$got" = "$verdict" ]; then echo "✓ $name is $got"; else echo "✗ $name is $got"; failed=1; fi
}

expect taken honest ":"
expect taken reserialised "yq -i -P '.' Chart.yaml"
expect refused planted-tests "mkdir -p templates/tests && printf 'kind: ConfigMap\n' > templates/tests/planted.yaml"
expect refused planted-ci "mkdir -p templates/ci && printf 'kind: ConfigMap\n' > templates/ci/p.yaml"
expect refused planted-root "printf 'x\n' > .helmignore"
expect refused changed "printf '\n# changed\n' >> values.yaml"
expect refused missing "rm values.schema.json"
expect refused second-chart "mkdir -p ../other && printf 'x\\n' > ../other/Chart.yaml"
expect refused other-version "yq -i '.version = \"2.0.1\"' Chart.yaml"
exit "$failed"
