#!/usr/bin/env bash
# invariant: the Manifest gate: an app's manifest.yaml rendered by the pinned manifest chart, in
# every environment it declares, with what a deploy would hand it (context.sh) and a placeholder
# digest. The chart's schema is strict and its templates refuse what a schema cannot say (a
# workload an environment misspells, a consumer its provider does not admit, a volume that leaves
# its directory, a dashboard Grafana would refuse), so a manifest that passes here installs, and
# one that does not never builds an image. Every environment is rendered before the verdict, so
# one run names every fault. Then every host routed is checked against the platform's grants.
# usage: manifest.sh <manifest> [<app>]; <app> is the name the caller deploys it as (image-name).
set -uo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
manifest="$1" app="${2:-}"
unit="$(dirname "$manifest")"

# outside: an annotation names its file from the repository's root, not the working directory.
annotated=$(realpath --relative-to="${GITHUB_WORKSPACE:-.}" "$manifest" 2>/dev/null || echo "$manifest")

fail() {
  echo "::error file=$annotated::$1"
  if [ -n "${GATE_NOTE_FILE:-}" ]; then echo "${2:-$1}" > "$GATE_NOTE_FILE"; fi
  exit 1
}

[ -f "$manifest" ] || fail "no manifest at $manifest" "no manifest"
version=$(yq '.apiVersion' "$manifest") kind=$(yq '.kind' "$manifest") name=$(yq '.identity.name' "$manifest")
if [ "$version" != "studio.jterrazz.com/v2" ] || [ "$kind" != "Application" ]; then
  fail "the deploy contract is \`apiVersion: studio.jterrazz.com/v2\`, \`kind: Application\`; this file states $version, $kind" "not a v2 Application"
fi
if [ -n "$app" ] && [ "$name" != "$app" ]; then
  fail "identity.name ($name) differs from the name it deploys as ($app): the namespace, the secrets folder and the image share the app's one name" "identity.name"
fi
# hazard: the folders an older contract read; a dashboard or a rule left there would stop being
# provisioned without a word. `observability/` is telemetry/'s former name, with no alias.
for stale in application.yaml dashboards alerts observability; do
  if [ -e "$unit/$stale" ]; then
    fail "$unit/$stale is not read any more: the contract is manifest.yaml, telemetry/dashboards and telemetry/alerts" "$stale left behind"
  fi
done
# invariant: `context`, `defaults` and `global` belong to the deployer (context.sh), the chart and
# helm, never to a manifest: one that wrote them would render here with values (a secrets folder,
# a registry) the cluster's ownership policy refuses at install.
for key in context defaults global; do
  if [ "$(yq "has(\"$key\")" "$manifest")" = "true" ]; then
    fail "\`$key\` is not the manifest's to write: the deployer and the chart hold it" "$key written"
  fi
done

# shellcheck source=SCRIPTDIR/chart.sh
source "$here/chart.sh"
# shellcheck source=SCRIPTDIR/helm.sh
source "$here/helm.sh" || fail "helm could not be installed" "helm"
chart=$(chart_fetch "$RUNNER_TEMP/studio-chart") || exit 1

names="$chart/files/names.yaml"
registry=$(yq -er '.registry.host' "$names")
pattern=$(yq -er '.application.namespace' "$names")
environments=$(yq -r '.environments // {} | keys | .[]' "$manifest")
[ -n "$environments" ] || fail "a manifest declares environments" "no environment"

failed=()
for environment in $environments; do
  # shellcheck disable=SC2059
  release=$(printf "$pattern" "$name" "$environment")
  values="$RUNNER_TEMP/studio-context-$environment.json"
  if ! bash "$chart/deployer/context.sh" "$manifest" "$environment" \
    "$registry/$name@sha256:$(printf '0%.0s' {1..64})" "${GITHUB_REPOSITORY:-jterrazz/$name}" > "$values"; then
    failed+=("$environment")
    continue
  fi
  if output=$("$HELM" template "$release" "$chart" --namespace "$release" -f "$manifest" -f "$values" 2>&1); then
    echo "$environment: $(grep -c '^kind: ' <<< "$output") objects"
    mkdir -p "$RUNNER_TEMP/studio-render"
    echo "$output" > "$RUNNER_TEMP/studio-render/$release.yaml"
  else
    failed+=("$environment")
    # value: helm's own words, one annotation per environment; its first line names the fault.
    message=$(grep -v '^$' <<< "$output" | sed 's/^Error: //' | tr '\n' ' ' | cut -c1-900)
    echo "$output"
    echo "::error file=$annotated,title=Manifest · $environment::$message"
  fi
done

# invariant: the platform's consent, read where it lives: every host a release routes is one
# studio-infrastructure grants the app, in `applications` of its policy/applications.yaml at
# main, which is what the cluster's ownership policy enforces at install. The platform keeps no
# copy of this manifest, so this is where an ungranted host is caught: before the image builds,
# not as a deploy refused at admission. STUDIO_GRANTS names a stand-in for that file, relative to
# the workspace (the self-test's fixtures; never an app's).
if [ "${#failed[@]}" -eq 0 ]; then
  grants="$RUNNER_TEMP/studio-grants.yaml"
  if [ -n "${STUDIO_GRANTS:-}" ]; then
    case "$STUDIO_GRANTS" in /*) source_file="$STUDIO_GRANTS" ;; *) source_file="${GITHUB_WORKSPACE:-$PWD}/$STUDIO_GRANTS" ;; esac
    cp "$source_file" "$grants" || fail "no grants file at $source_file" "grants"
  elif ! curl -fsSL --retry 3 -o "$grants" \
    "https://raw.githubusercontent.com/$CHART_REPOSITORY/main/src/kubernetes/policy/applications.yaml"; then
    fail "the host grants could not be read from $CHART_REPOSITORY" "grants unread"
  fi
  for environment in $environments; do
    # shellcheck disable=SC2059
    release=$(printf "$pattern" "$name" "$environment")
    routes="$RUNNER_TEMP/studio-render/$release.routes"
    yq -N -o=json -I=0 'select(.kind == "IngressRoute") | .spec' "$RUNNER_TEMP/studio-render/$release.yaml" |
      jq -r '.entryPoints[] as $listener | .routes[] | [$listener,(.match | split("`")[1])] | @tsv' > "$routes" ||
      fail "unreadable routes" "grants"
    while IFS=$'\t' read -r listener host; do
      if [ "$(HOST="$host" ENTRY="$listener" APP="$name" ENVIRONMENT="$environment" yq '.applications[strenv(APP)].routes[strenv(ENVIRONMENT)][strenv(ENTRY)] // [] | contains([strenv(HOST)])' "$grants")" != "true" ]; then
        failed+=("$environment")
        echo "::error file=$annotated,title=Manifest · $environment::$host is not granted to $name: add it to applications in $CHART_REPOSITORY's src/kubernetes/policy/applications.yaml, merged before this deploys"
      fi
    done < "$routes"
  done
fi

if [ "${#failed[@]}" -gt 0 ]; then
  note=$(printf '%s, ' "${failed[@]}")
  if [ -n "${GATE_NOTE_FILE:-}" ]; then echo "${note%, }" > "$GATE_NOTE_FILE"; fi
  echo "manifest: $name does not render in ${note%, } with chart $CHART_VERSION"
  exit 1
fi
echo "manifest: $name renders in $(echo "$environments" | tr '\n' ' ')with chart $CHART_VERSION"
