#!/usr/bin/env bash
# invariant: a deployment is verified when every Deployment in its namespace is rolled out and
# every public route answers as its `studio.jterrazz.com/smoke-*` annotations say (path, expected codes,
# Location, method; `smoke-probe: "false"` opts a route out; a route that states nothing is asked
# GET / and expects 200), the contract studio-infrastructure's platform suite reads too. A
# namespace whose Deployment no longer runs DIGEST was deployed again since: it fails Verify before
# an alias can move. Writes REPORT; exits 1 on a failed rollout or probe.
# shellcheck disable=SC2016
set -uo pipefail
ns="$NAMESPACE"
jq -n --arg env "$ENVIRONMENT" --arg ns "$ns" '{env: $env, namespace: $ns, ready: null, probes: [], outcome: "failure", superseded: false, promoted: null}' > "$REPORT"
update() { jq "$@" "$REPORT" > "$REPORT.tmp" && mv "$REPORT.tmp" "$REPORT"; }

set -e
deployments=$(kubectl get deployments -n "$ns" -o name)
[ -n "$deployments" ] || { echo "::error::No Deployment in $ns"; exit 1; }
while IFS= read -r deployment; do
  kubectl rollout status "$deployment" -n "$ns" --timeout="${ROLLOUT_TIMEOUT:-120s}"
done <<< "$deployments"
snapshot=$(kubectl get deployments -n "$ns" -o json)
ready=$(jq -r '"\([.items[].status.readyReplicas // 0] | add // 0)/\([.items[].spec.replicas // 0] | add // 0)"' <<< "$snapshot")
update --arg ready "$ready" --arg digest "$DIGEST" '.ready = $ready | .digest = $digest'
echo "ready $ready"
# invariant: an empty or mixed rollout must never authorize promotion.
expected="$REGISTRY/$IMAGE@$DIGEST"
jq -e --arg image "$expected" -f "$(dirname "$0")/ready.jq" <<< "$snapshot" >/dev/null || {
  echo "::error::Incomplete, mixed or superseded rollout in $ns"
  exit 1
}

failed=0
routes=$(kubectl get ingressroutes.traefik.io -n "$ns" -o json | jq -c '
  .items[] | (.metadata.annotations // {}) as $a
  | select(($a["studio.jterrazz.com/smoke-probe"] // "") | ascii_downcase != "false")
  | .spec.entryPoints as $entries
  | .spec.routes[]? as $rule
  | [$rule.match // "" | scan("Host\\(`([^`]+)`\\)")[0]] | unique[] as $host
  | {host: $host, public: ($entries == ["tunnel"]), service: $rule.services[0].name,
     prefix: ([$rule.match | scan("^Host[(][^)]+[)] && PathPrefix[(]`([^`]+)`")[0]][0] // ""),
     path: (($a["studio.jterrazz.com/smoke-path"] // "/") | if startswith("/") then . else "/" + . end),
     expect: (($a["studio.jterrazz.com/smoke-expect"] // "200") | split(",") | map(tonumber)),
     location: ($a["studio.jterrazz.com/smoke-location"] // ""),
     method: ($a["studio.jterrazz.com/smoke-method"] // "GET")}')
while read -r route; do
  [ -z "$route" ] && continue
  host=$(jq -r .host <<< "$route") path=$(jq -r .path <<< "$route") method=$(jq -r .method <<< "$route")
  location=$(jq -r .location <<< "$route")
  url="https://$host$path"
  # invariant: ready.jq already checked every replica and image. Only the tunnel
  # serves public URLs. A private route must match a kubelet readiness probe.
  if jq -e '.public == false' <<< "$route" >/dev/null; then
    if ! jq -e --argjson route "$route" -f "$(dirname "$0")/private-ready.jq" <<< "$snapshot" >/dev/null; then
      echo "::error::No matching Kubernetes readiness probe for $url"
      exit 1
    fi
    echo "Kubernetes readiness confirmed for $url"
    continue
  fi
  ok=false status=0 redirect=""
  # value: six tries over about a minute: a route's certificate or its endpoints can trail the
  # rollout by seconds.
  for _ in 1 2 3 4 5 6; do
    answer=$(curl -s -o /dev/null -X "$method" --max-time 10 -w '%{http_code} %{redirect_url}' "$url") || answer="000 "
    status=$((10#${answer%% *})) redirect=${answer#* }
    if jq -e --argjson s "$status" '.expect | index($s) != null' <<< "$route" >/dev/null \
      && { [ -z "$location" ] || [ "$redirect" = "$location" ]; }; then
      ok=true
      break
    fi
    sleep 10
  done
  echo "$method $url → $status${redirect:+ ($redirect)} $([ "$ok" = true ] && echo ok || echo "FAILED, expected $(jq -c .expect <<< "$route")")"
  if [ "$ok" != true ]; then
    failed=1
    echo "::error::$method $url answered $status, its smoke annotations expect $(jq -r '.expect | join(" or ")' <<< "$route")${location:+ to $location}"
  fi
  update --argjson route "$route" --arg url "$url" --argjson status "$status" --argjson ok "$ok" \
    '.probes += [{url: $url, path: $route.path, method: $route.method, expect: $route.expect, status: $status, ok: $ok}]'
done <<< "$routes"
if [ "$failed" -ne 0 ]; then exit 1; fi
update '.outcome = "success"'
