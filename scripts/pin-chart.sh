#!/usr/bin/env bash
# invariant: accept only the unique entry the chart tag records, verified by packaging its source.
set -euo pipefail
version=${1:?set VERSION to a published manifest version}
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]
here=$(cd "$(dirname "$0")" && pwd)
# shellcheck source=SCRIPTDIR/chart.sh
source "$here/chart.sh"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
CHART_VERSION=$version
CHART_TAG="manifest-v$version"
CHART_DIGEST=$(curl -fsSL "https://raw.githubusercontent.com/$CHART_REPOSITORY/refs/tags/$CHART_TAG/$CHART_PATH.digests" |
  awk -v v="$version" '$1 == v { print $2 }')
[[ $CHART_DIGEST =~ ^sha256:[0-9a-f]{64}$ ]]
HELM=${HELM:-helm}
chart_fetch "$tmp/verification" >/dev/null
printf '%s %s\n' "$CHART_VERSION" "$CHART_DIGEST" > "$here/../chart.lock"
