#!/usr/bin/env bash
# invariant: what a Deploy job would otherwise read from the registry, staged by a job
# connect-infra logged in: the manifest chart at the pinned version, and the digest the built tag
# points at. A job in a GitHub environment presents a token Infisical does not trust, so it
# never holds the registry account.
# hazard: every repository pushes to the registry with one account, so a chart pulled by version
# alone is whatever the last writer put under it. It is taken only when it is, file for file, the
# chart of the pinned commit of the public repository, which is also the one Check rendered the
# manifest with (chart.sh).
# usage: stage.sh <registry> <digest> <directory>
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
registry="$1" digest="$2" stage="$3"
# shellcheck source=SCRIPTDIR/chart.sh
source "$here/chart.sh"
# shellcheck source=SCRIPTDIR/helm.sh
source "$here/helm.sh"

# hazard: read from the environment, never interpolated into the script text by an expression.
printf '%s' "$DOCKER_REGISTRY_PASSWORD" | "$HELM" registry login "$registry" \
  --username "$DOCKER_REGISTRY_USERNAME" --password-stdin
mkdir -p "$stage"
"$HELM" pull "oci://$registry/charts/manifest" --version "$CHART_VERSION" --destination "$stage"

source_chart=$(chart_fetch "$RUNNER_TEMP/studio-chart")
unpacked="$RUNNER_TEMP/studio-chart-published"
rm -rf "$unpacked" && mkdir -p "$unpacked"
tar -xzf "$stage/manifest-$CHART_VERSION.tgz" -C "$unpacked"
# outside: `helm package` rewrites Chart.yaml and leaves out what the chart's .helmignore names
# (its fixtures and tests); every other file is compared, both ways.
if ! diff -r --exclude=Chart.yaml --exclude=.helmignore --exclude=ci --exclude=tests "$unpacked/manifest" "$source_chart"; then
  echo "::error::charts/manifest:$CHART_VERSION in $registry is not the chart of $CHART_REPOSITORY@${CHART_COMMIT:0:7}: nothing deploys through it"
  exit 1
fi
published=$(yq '.version' "$unpacked/manifest/Chart.yaml")
[ "$published" = "$CHART_VERSION" ] || { echo "::error::the pulled chart states version $published, not $CHART_VERSION"; exit 1; }

# value: no .json here: Summary gathers every artifact and reads its .json files as reports.
printf '%s\n' "$digest" > "$stage/digest"
ls "$stage"
