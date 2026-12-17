#!/usr/bin/env bash
# invariant: one environment of an app rolled out: the namespace it owns, then `helm upgrade
# --install` of its manifest.yaml through the staged manifest chart, by digest. It reads nothing
# from the registry and holds no credential: `registry-credentials` is synced into the namespace
# by the Infisical operator, and the app's secrets from the folder the chart derives,
# /applications/<app>.
# usage: rollout.sh; reads REGISTRY, IMAGE, ENVIRONMENT, TAG, MANIFEST, TIMEOUT.
set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=SCRIPTDIR/helm.sh
source "$here/helm.sh"

repo_name="${GITHUB_REPOSITORY#*/}"
# invariant: the image is named after the app, whose name the namespace, the secrets folder and
# the ownership policy's `studio.jterrazz.com/app` label all carry.
app=$(yq '.identity.name' "$MANIFEST")
if [ "$app" != "$IMAGE" ]; then
  echo "::error file=$MANIFEST::identity.name ($app) differs from image-name ($IMAGE): the namespace, the secrets folder and the image must share the app's one name"
  exit 1
fi
# invariant: only the verified chart provides the naming rules and the deploy context.
# shellcheck source=SCRIPTDIR/chart.sh
source "$here/chart.sh"
stage="$RUNNER_TEMP/studio-stage"
DIGEST=$(bash "$here/staged-digest.sh" "$stage")
chart="$stage/manifest-$CHART_VERSION.tgz"
unpacked=$(mktemp -d)
trap 'rm -rf "$unpacked"' EXIT
chart_unpack "$chart" "$unpacked"
chart_pinned "$unpacked/manifest" "$chart"
names="$unpacked/manifest/files/names.yaml"
pattern=$(yq -er '.application.namespace' "$names")
labels=$(yq -er '.labels' "$names")
REGISTRY=$(yq -er '.registry.host' "$names")
bash "$here/evidence.sh" verify "$REGISTRY/$IMAGE@$DIGEST" "$RUNNER_TEMP/studio-proof"
# shellcheck disable=SC2059
ns=$(printf "$pattern" "$IMAGE" "$ENVIRONMENT")
report="$RUNNER_TEMP/studio-report/deploy-$ENVIRONMENT.json"
mkdir -p "$RUNNER_TEMP/studio-report"
jq -n --arg env "$ENVIRONMENT" --arg ns "$ns" --arg tag "$TAG" --arg digest "$DIGEST" \
  '{env: $env, namespace: $ns, tag: $tag, digest: $digest, outcome: "failure"}' > "$report"

# invariant: `github.repository` is the CALLING repository even through a reusable workflow,
# which is the point: the chart stamps it on the Deployment as `studio.jterrazz.com/repository`,
# the one place the cluster records which repository rebuilds a workload, read by
# studio-infrastructure's `make redeploy-apps`.
context="$RUNNER_TEMP/studio-context-$ENVIRONMENT.json"
bash "$unpacked/manifest/deployer/context.sh" "$MANIFEST" "$ENVIRONMENT" "$REGISTRY/$IMAGE@$DIGEST" "$GITHUB_REPOSITORY" > "$context"

echo "image: $REGISTRY/$IMAGE@$DIGEST"
# invariant: the platform grants the namespace and RoleBinding before an app deploys.
kubectl get namespace "$ns" -o json | jq -e --arg key "$labels" --arg repo "$repo_name" \
  --arg app "$IMAGE" --arg env "$ENVIRONMENT" '
  .metadata.labels | .[$key+"/repository"] == $repo and .[$key+"/app"] == $app and
  .[$key+"/environment"] == $env and .["pod-security.kubernetes.io/enforce"] == "restricted"' >/dev/null
kubectl -n "$ns" get rolebinding app-namespace-admin -o json | jq -e --arg user "github:$GITHUB_REPOSITORY" '
  .roleRef.name == "app-namespace-admin" and .roleRef.kind == "ClusterRole" and
  (.subjects | length == 1) and .subjects[0].kind == "User" and .subjects[0].name == $user' >/dev/null
# invariant: the image is deployed BY DIGEST, so two environments each run what they were
# deployed with, and a later push to any tag changes nothing until the next deploy.
# value: 10 revisions, so three failed attempts in a row never evict the last good one a
# `helm rollback` returns to (3 did); the cost is a few Secrets per namespace.
"$HELM" upgrade --install "$ns" "$chart" \
  -f "$MANIFEST" \
  -f "$context" \
  -n "$ns" \
  --history-max 10 \
  --wait --timeout "$TIMEOUT" --rollback-on-failure
jq '.outcome = "success"' "$report" > "$report.tmp" && mv "$report.tmp" "$report"
