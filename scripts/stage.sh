#!/usr/bin/env bash
# invariant: what a Deploy job would otherwise read from the registry, staged by a job
# connect-infra logged in: the manifest chart at the pinned version, and the digest the built tag
# points at. A job in a GitHub environment presents a token Infisical does not trust, so it
# never holds the registry account.
# hazard: every repository pushes to the registry with one account, so a chart pulled by version
# alone is whatever the last writer put under it. It is taken only when its digest, over every
# file at every depth, is the one chart.lock pins, which is also the chart Check rendered
# the manifest with (chart_verify).
# usage: stage.sh <registry> <digest> <directory>
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
registry="$1" digest="$2" stage="$3"
# shellcheck source=SCRIPTDIR/registry-credentials.sh
source "$here/registry-credentials.sh"
# shellcheck source=SCRIPTDIR/chart.sh
source "$here/chart.sh"
# shellcheck source=SCRIPTDIR/helm.sh
source "$here/helm.sh"

# hazard: read from the environment, never interpolated into the script text by an expression.
printf '%s' "$REGISTRY_PUSH_PASSWORD" | "$HELM" registry login "$registry" \
  --username "$REGISTRY_PUSH_USERNAME" --password-stdin
mkdir -p "$stage"
"$HELM" pull "oci://$registry/charts/manifest" --version "$CHART_VERSION" --destination "$stage"

if ! chart_verify "$stage/manifest-$CHART_VERSION.tgz"; then
  echo "::error::charts/manifest:$CHART_VERSION in $registry is not the pinned chart, $CHART_DIGEST: nothing deploys through it"
  exit 1
fi

# value: no .json here: Summary gathers every artifact and reads its .json files as reports.
printf '%s\n' "$digest" > "$stage/digest"
git rev-parse HEAD > "$stage/commit"
bash "$here/staged-digest.sh" "$stage"
