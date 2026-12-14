#!/usr/bin/env bash
# invariant: the one pin of the chart every app deploys through, studio-infrastructure's
# `charts/manifest`: the version the registry serves it under, and the commit of the public
# repository that holds exactly that version. Check renders a manifest with the commit's copy,
# since a pull request's job reaches no registry; Build pulls the version and refuses it unless
# it is that copy, file for file (stage.sh). So what Check judged is what Deploy installs.
# hazard: both move together, in one commit here, when the apps are to take a newer chart; a
# commit whose Chart.yaml names another version fails every run at its first step.
# Sourced: it defines the pin and `chart_fetch <directory>`.
export CHART_REPOSITORY="jterrazz/studio-infrastructure"
export CHART_PATH="src/kubernetes/charts/manifest"
export CHART_VERSION="1.0.0"
export CHART_COMMIT="74caa01888a1f6ee1107037fed727ced7d071326"

# invariant: the chart's directory at the pinned commit, fetched once per job into <directory>;
# prints the chart's path. One shallow fetch of one commit, with no credential: the repository
# is public.
chart_fetch() {
  local directory="$1" chart version
  chart="$directory/$CHART_PATH"
  if [ ! -f "$chart/Chart.yaml" ]; then
    rm -rf "$directory"
    git init -q "$directory"
    git -C "$directory" fetch -q --depth 1 "https://github.com/$CHART_REPOSITORY" "$CHART_COMMIT"
    git -C "$directory" sparse-checkout set "$CHART_PATH"
    git -C "$directory" checkout -q FETCH_HEAD
  fi
  version=$(yq '.version' "$chart/Chart.yaml")
  if [ "$version" != "$CHART_VERSION" ]; then
    echo "::error::scripts/chart.sh pins chart $CHART_VERSION, but $CHART_REPOSITORY@${CHART_COMMIT:0:7} holds $version: the version and the commit move together" >&2
    return 1
  fi
  echo "$chart"
}
