#!/usr/bin/env bash
# invariant: the pin of scripts/chart.sh, held against its own chart and against archives built
# here from it. The pinned commit packages to the pinned digest (chart_fetch), and the same
# commit under another digest is refused. chart_verify takes the honest archive only: a file
# planted at any depth (a templates/Chart.yaml, which an exclusion by name once let through,
# templates/tests/, a root dotfile), one changed, one missing, a Chart.yaml re-serialised or
# naming another version, a second top-level directory, a link and a path that climbs out of the
# chart are refused. Self-test runs it; a laptop does with HELM naming its helm and RUNNER_TEMP a
# scratch directory.
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=SCRIPTDIR/../scripts/chart.sh
source "$here/../scripts/chart.sh"
# shellcheck source=SCRIPTDIR/../scripts/helm.sh
source "$here/../scripts/helm.sh"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
failed=0
say() { if [ "$1" = "$2" ]; then echo "✓ $3 is $2"; else echo "✗ $3 is $2, expected $1"; failed=1; fi; }

chart=$(chart_fetch "$RUNNER_TEMP/studio-chart") || exit 1
echo "✓ $CHART_REPOSITORY@$CHART_TAG packages to $CHART_DIGEST"
record="$RUNNER_TEMP/studio-chart/source/$CHART_PATH.digests"
test "$(awk -v v="$CHART_VERSION" '$1==v {print $2}' "$record")" = "$CHART_DIGEST" || exit 1
if (CHART_DIGEST="sha256:$(printf '0%.0s' {1..64})" && chart_fetch "$RUNNER_TEMP/studio-chart") > /dev/null 2>&1; then got=taken; else got=refused; fi
say refused "$got" "the pinned commit under another digest"

# invariant: archive <name> <edit> copies the pinned chart, runs <edit> inside it, prints the archive.
archive() {
  local name="$1" edit="$2"
  rm -rf "${work:?}/$name" && mkdir -p "$work/$name"
  cp -R "$chart" "$work/$name/manifest"
  (cd "$work/$name/manifest" && eval "$edit")
  tar -czf "$work/$name.tgz" -C "$work/$name" .
  echo "$work/$name.tgz"
}

# invariant: expect <verdict> <name> <edit>; the refusal's words are kept in $work/<name>.err.
expect() {
  local verdict="$1" name="$2" edit="$3" path got
  path=$(archive "$name" "$edit")
  if chart_verify "$path" 2> "$work/$name.err"; then got=taken; else got=refused; fi
  say "$verdict" "$got" "$name"
}

expect taken honest ":"
expect refused planted-chart-yaml "printf 'apiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: planted\n' > templates/Chart.yaml"
expect refused planted-tests "mkdir -p templates/tests && printf 'kind: ConfigMap\n' > templates/tests/planted.yaml"
expect refused planted-ci "mkdir -p templates/ci && printf 'kind: ConfigMap\n' > templates/ci/p.yaml"
expect refused planted-root "printf 'x\n' > .planted"
expect refused changed "printf '\n# changed\n' >> values.yaml"
expect refused missing "rm values.schema.json"
expect refused reserialised "yq -i -P '.' Chart.yaml && printf '# re-serialised\n' >> Chart.yaml"
expect refused other-version "yq -i '.version = \"2.0.1\"' Chart.yaml"
expect refused second-chart "mkdir -p ../other && printf 'x\\n' > ../other/Chart.yaml"
expect refused planted-link "ln -s ../values.yaml templates/linked.yaml"

# value: a path that climbs out cannot be made by tar from a directory; python writes the entry.
python3 - "$work/climbing.tgz" "$chart" << 'PYTHON'
import io, sys, tarfile
with tarfile.open(sys.argv[1], "w:gz") as out:
    out.add(sys.argv[2], arcname="manifest")
    data = b"kind: ConfigMap\n"
    entry = tarfile.TarInfo("manifest/../../climbed.yaml")
    entry.size = len(data)
    out.addfile(entry, io.BytesIO(data))
PYTHON
if chart_verify "$work/climbing.tgz" 2> "$work/climbing.err"; then got=taken; else got=refused; fi
say refused "$got" "climbing"
grep -q 'outside the chart' "$work/climbing.err" || { echo "✗ climbing is refused for another reason"; failed=1; }
grep -q 'neither a directory nor a regular file' "$work/planted-link.err" || { echo "✗ planted-link is refused for another reason"; failed=1; }
exit "$failed"
