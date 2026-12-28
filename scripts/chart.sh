#!/usr/bin/env bash
# invariant: the one pin of the chart every app deploys through, studio-infrastructure's
# `charts/manifest`, as a pair: the version the registry serves it under, and the digest of its
# content, the line studio-infrastructure's src/kubernetes/charts/manifest.digests records for
# that version. Build pulls the version and takes it only when its digest is the pin
# (chart_verify); Check renders with a copy whose digest is the pin too (chart_fetch). So what
# Check judged is what Deploy installs, every file at every depth.
# invariant: the digest is studio-infrastructure's tools/deliver/chart.sh, repeated here: in
# the unpacked chart, every regular file, sorted bytewise by its path `./<path>`, one line
# `<sha256 of its bytes>  ./<path>` each; the digest is `sha256:` + the sha256 of those lines.
# Nothing is excluded, Chart.yaml counts as `helm package` writes it, and an archive holding
# anything but directories and regular files, or a path that leaves the chart, is refused before
# it is digested.
# hazard: the version and the digest move together, in one commit here, copied from a line of
# charts/manifest.digests: a pair no line records fails every Build at its pull, and a digest the
# commit below does not package to fails every run at its first step.
# value: CHART_TAG is an address, not a proof: Check needs the chart's source and reaches no
# registry, so it packages that commit's copy and takes it only when its digest is the pin. Any
# commit of the public repository that packages to the digest serves; a sentence of the chart's
# README changes nothing (its .helmignore keeps the manual out of the package).
# invariant: the tag addresses the source. Its packaged digest proves the content.
export CHART_REPOSITORY="jterrazz/studio-infrastructure"
export CHART_PATH="src/kubernetes/charts/manifest"
read -r CHART_VERSION CHART_DIGEST < "$(dirname "${BASH_SOURCE[0]}")/../chart.lock"
[[ $CHART_VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && $CHART_DIGEST =~ ^sha256:[0-9a-f]{64}$ ]] || exit 1
export CHART_VERSION CHART_DIGEST
export CHART_TAG="manifest-v$CHART_VERSION"

# outside: sha256sum on Linux, shasum on macOS: the same output format.
if command -v sha256sum > /dev/null 2>&1; then chart_sha=(sha256sum); else chart_sha=(shasum -a 256); fi

# invariant: the chart names two %s slots, first the application, then the environment.
chart_namespace() {
  if [[ ! $1 =~ ^([^%]*)%s([^%]*)%s([^%]*)$ ]]; then
    echo "::error::Invalid application namespace pattern in the chart" >&2
    return 1
  fi
  printf '%s%s%s%s%s\n' "${BASH_REMATCH[1]}" "$2" "${BASH_REMATCH[2]}" "$3" "${BASH_REMATCH[3]}"
}

# invariant: the digest of an unpacked chart, <directory> holding Chart.yaml at its root.
chart_digest() {
  [ -f "$1/Chart.yaml" ] || { echo "::error::$1 holds no Chart.yaml" >&2; return 1; }
  (cd "$1" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 "${chart_sha[@]}" | "${chart_sha[@]}" | cut -d' ' -f1 | sed 's/^/sha256:/')
}

# invariant: <archive> unpacked into the new directory <directory>, which then holds exactly one
# chart directory, `manifest`. Refused first: an entry that is neither a directory nor a regular
# file (a link would be outside the digest yet read by helm), and a path that is absolute or
# climbs out with `..`.
chart_unpack() {
  local archive="$1" directory="$2" listing
  listing=$(tar -tvzf "$archive") || { echo "::error::$archive is not a gzipped tar archive" >&2; return 1; }
  if cut -c1 <<< "$listing" | grep -q '[^-d]'; then
    echo "::error::$archive holds an entry that is neither a directory nor a regular file" >&2
    return 1
  fi
  if tar -tzf "$archive" | grep -qE '^/|(^|/)\.\.(/|$)'; then
    echo "::error::$archive holds a path outside the chart" >&2
    return 1
  fi
  mkdir -p "$directory" && tar -xzf "$archive" -C "$directory" || return 1
  if [ "$(find "$directory" -mindepth 1 -maxdepth 1 | wc -l | tr -d ' ')" != 1 ] || [ ! -d "$directory/manifest" ]; then
    echo "::error::$archive holds something other than one chart named manifest" >&2
    return 1
  fi
}

# invariant: an unpacked chart is the pinned one: its digest is CHART_DIGEST and its Chart.yaml
# names CHART_VERSION (the digest covers the version; the second test names the fault).
chart_pinned() {
  local chart="$1" what="$2" digest version
  digest=$(chart_digest "$chart") || return 1
  if [ "$digest" != "$CHART_DIGEST" ]; then
    echo "::error::$what has digest $digest; chart.lock pins charts/manifest $CHART_VERSION at $CHART_DIGEST" >&2
    return 1
  fi
  version=$(yq '.version' "$chart/Chart.yaml")
  if [ "$version" != "$CHART_VERSION" ]; then
    echo "::error::$what is chart $version; chart.lock pins $CHART_VERSION: the version and the digest move together" >&2
    return 1
  fi
}

# invariant: the pinned chart as Check renders with it, under <directory>, once per job; prints
# its path. The tagged chart is fetched (one shallow fetch of its commit, with no
# credential: the repository is public), packaged by the pinned helm, unpacked, and taken only
# when it is the pin: what renders is the package, never the source tree. Needs HELM (helm.sh).
chart_fetch() {
  local directory="$1" source="$1/source" chart="$1/chart/manifest"
  if [ ! -f "$chart/Chart.yaml" ]; then
    rm -rf "$directory"
    git init -q "$source"
    git -C "$source" fetch -q --depth 1 "https://github.com/$CHART_REPOSITORY" "refs/tags/$CHART_TAG" || return 1
    git -C "$source" sparse-checkout set "$CHART_PATH"
    git -C "$source" checkout -q FETCH_HEAD
    mkdir -p "$directory/package"
    "$HELM" package "$source/$CHART_PATH" --destination "$directory/package" > /dev/null || return 1
    chart_unpack "$directory/package"/*.tgz "$directory/chart" || return 1
  fi
  chart_pinned "$chart" "$CHART_REPOSITORY@$CHART_TAG's charts/manifest, packaged" || return 1
  echo "$chart"
}

# invariant: <archive> (the chart pulled from the registry) is the pin, every file at every depth.
chart_verify() {
  local archive="$1" work verdict=0
  work=$(mktemp -d)
  chart_unpack "$archive" "$work/chart" && chart_pinned "$work/chart/manifest" "$archive" || verdict=1
  rm -rf "$work"
  return "$verdict"
}
