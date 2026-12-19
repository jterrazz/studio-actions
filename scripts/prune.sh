#!/usr/bin/env bash
# invariant: resolve the complete inventory before deleting by digest. A digest
# can have several tags and serve several environments of the same application.
set -euo pipefail
image=$1
# shellcheck source=registry.sh
. "$(dirname "$0")/registry.sh"
base="https://$REGISTRY/v2/$image"
request() { curl -fsS --netrc-file "$REGISTRY_NETRC" -H "Accept: $ACCEPT" "$@"; }
work=$(mktemp -d)
trap 'rm -rf "$work"; rm -f "$REGISTRY_NETRC"' EXIT

request -D "$work/headers" "$base/tags/list" > "$work/list"
if grep -qi '^link:' "$work/headers"; then echo "Incomplete tag page" >&2; exit 1; fi
jq -er --arg image "$image" '
  select(.name == $image) | .tags | select(type == "array" and length > 0 and length == (unique | length))
  | .[] | select(type == "string" and test("^[A-Za-z0-9_][A-Za-z0-9_.-]*$") or error("invalid tag"))
' "$work/list" > "$work/tags"
jq -er 'select(type == "array" and length > 0 and length == (unique | length)) | .[]
    | select(test("^[a-z0-9][a-z0-9-]*$") or error("invalid environment"))' <<< "$ENVIRONMENTS" > "$work/envs"

# invariant: keep all revisions still known to Kubernetes, including failed
# rollouts. Only Verify writes a verified tag, so failed builds cannot age
# the last confirmed release out of the rollback window.
touch "$work/keep" "$work/builds"
while read -r env; do
  kubectl get deployments,replicasets -n "$image-$env" -o json |
    jq -er --arg prefix "$REGISTRY/$image@" '
      .items | select(any(.kind == "Deployment") and any(.kind == "ReplicaSet"))
      | .[] | .spec.template.spec.containers | select(length > 0 or error("empty workload"))
      | .[].image | select(startswith($prefix) or error("unexpected image"))
      | ltrimstr($prefix) | select(test("^sha256:[a-f0-9]{64}$") or error("missing digest"))
    ' >> "$work/keep"
  awk -v prefix="verified-$env-" 'index($0,prefix)==1 {print}' "$work/tags" | sort -V | tail -n 2 >> "$work/aliases"
done < "$work/envs"

awk '/^v[0-9]/' "$work/tags" | sort -Vr | awk -v limit="${KEEP_VERSIONS:-3}" 'NR<=limit' >> "$work/aliases"
while read -r tag; do
  digest=$(request -I "$base/manifests/$tag" | awk 'tolower($1)=="docker-content-digest:" {print $2}' | tr -d '\r')
  [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]] || { echo "Missing digest for $tag" >&2; exit 1; }
  printf '%s %s\n' "$digest" "$tag" >> "$work/resolved"
  case "$tag" in
    sha-*)
      created=$(docker buildx imagetools inspect "$REGISTRY/$image@$digest" --format '{{json .Image}}' |
        jq -er '(.created // ([.[] | .created? // empty] | max)) | select(type == "string" and test("^[0-9]{4}-"))')
      printf '%s %s\n' "$created" "$tag" >> "$work/builds" ;;
    v[0-9]*|verified-*) ;;
    *) echo "$tag" >> "$work/aliases" ;;
  esac
done < "$work/tags"
sort -r "$work/builds" | awk -v limit="${KEEP_BUILDS:-5}" 'NR<=limit {print $2}' >> "$work/aliases"
awk 'FILENAME==ARGV[1] {tag[$1]=1; next} $2 in tag {print $1}' "$work/aliases" "$work/resolved" >> "$work/keep"
awk 'FILENAME==ARGV[1] {keep[$1]=1; next} !($1 in keep) {print $1}' "$work/keep" "$work/resolved" | sort -u > "$work/remove"

deleted=0
while read -r digest; do
  if ! request -X DELETE "$base/manifests/$digest" -o /dev/null; then
    echo "Pruned $deleted manifests before registry refusal" >&2
    exit 1
  fi
  deleted=$((deleted + 1))
done < "$work/remove"
echo "Pruned $deleted manifests"
