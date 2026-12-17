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
pattern=$(yq -er '.application.namespace' "$unpacked/manifest/files/names.yaml")
# shellcheck disable=SC2059
ns=$(printf "$pattern" "$IMAGE" "$ENVIRONMENT")
echo "namespace=$ns" >> "$GITHUB_OUTPUT"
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
# hazard: the namespace and its RoleBinding come BEFORE helm, and helm gets no
# `--create-namespace`. The repository owns a namespace only through the
# `studio.jterrazz.com/repository` label it sets when creating it, and works inside it only
# through the RoleBinding it grants itself there; studio-infrastructure's app-deployer-ownership
# policy enforces both.
kubectl apply -f - <<NAMESPACE
apiVersion: v1
kind: Namespace
metadata:
  name: $ns
  labels:
    # invariant: application, the tree's word (was app); every selector admits it from manifest 2.4.0.
    studio.jterrazz.com/tier: application
    studio.jterrazz.com/app: $IMAGE
    studio.jterrazz.com/environment: $ENVIRONMENT
    studio.jterrazz.com/repository: $repo_name
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata:
  name: app-namespace-admin
  namespace: $ns
roleRef:
  apiGroup: rbac.authorization.k8s.io
  kind: ClusterRole
  name: app-namespace-admin
subjects:
  - apiGroup: rbac.authorization.k8s.io
    kind: User
    name: github:$GITHUB_REPOSITORY
NAMESPACE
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
