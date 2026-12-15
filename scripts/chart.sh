#!/usr/bin/env bash
# invariant: the one pin of the chart every app deploys through, studio-infrastructure's
# `charts/manifest`: the version the registry serves it under, and the commit of the public
# repository that holds exactly that version. Check renders a manifest with the commit's copy,
# since a pull request's job reaches no registry; Build pulls the version and refuses it unless
# it is that copy, file for file (chart_verify). So what Check judged is what Deploy installs.
# hazard: both move together, in one commit here, when the apps are to take a newer chart; a
# commit whose Chart.yaml names another version fails every run at its first step. The commit
# must stay reachable from studio-infrastructure's main: a commit only a deleted branch held
# (a squash merge) fails every run at its first step too.
# hazard: temporary. 7be961c is the commit of studio-infrastructure's branch restructure/manifest
# that chart 2.0.0 was aligned on. The registry's 2.0.0 is packaged from main's tree, README.md
# included, and the branch has since rewritten charts/manifest/README.md (1151e31): so before this
# repository merges, CHART_COMMIT moves to the commit of main the registry's 2.0.0 was published
# from (the merge commit), and its Self-test proves it. Squashed, the same: the squash commit.
# Sourced: it defines the pin, `chart_fetch <directory>` and `chart_verify <archive> <chart>`.
export CHART_REPOSITORY="jterrazz/studio-infrastructure"
export CHART_PATH="src/kubernetes/charts/manifest"
export CHART_VERSION="2.0.0"
export CHART_COMMIT="7be961c8665335f18e3483556b1647a838f25791"

# invariant: the chart's directory at the pinned commit, fetched once per job into <directory>;
# prints the chart's path. One shallow fetch of one commit, with no credential: the repository
# is public. The commit is named by its full hash, so what is fetched is that content or nothing.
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
  if [ "$(git -C "$directory" rev-parse HEAD)" != "$CHART_COMMIT" ]; then
    echo "::error::$directory is not $CHART_REPOSITORY@$CHART_COMMIT" >&2
    return 1
  fi
  version=$(yq '.version' "$chart/Chart.yaml")
  if [ "$version" != "$CHART_VERSION" ]; then
    echo "::error::scripts/chart.sh pins chart $CHART_VERSION, but $CHART_REPOSITORY@${CHART_COMMIT:0:7} holds $version: the version and the commit move together" >&2
    return 1
  fi
  echo "$chart"
}

# invariant: <archive> (a chart pulled from the registry) is exactly <chart> (the pinned commit's
# directory) as `helm package` ships it. Both sides go through the same packaging: the commit's
# copy is packaged here, both archives are unpacked, and the two trees are compared whole, every
# file at every depth, with nothing excluded. Chart.yaml alone is compared as data, since each
# helm re-serialises it. A file added, removed or changed anywhere, `templates/tests/` included,
# fails. Needs HELM (helm.sh).
chart_verify() {
  local archive="$1" chart="$2" work published local_tree
  work=$(mktemp -d)
  published="$work/published" local_tree="$work/local"
  mkdir -p "$published" "$local_tree" "$work/package"
  tar -xzf "$archive" -C "$published" || { rm -rf "$work"; return 1; }
  "$HELM" package "$chart" --destination "$work/package" > /dev/null || { rm -rf "$work"; return 1; }
  tar -xzf "$work/package"/*.tgz -C "$local_tree"
  local verdict=0
  if [ ! -d "$published/manifest" ] || [ "$(find "$published" -mindepth 1 -maxdepth 1 | wc -l)" -ne 1 ]; then
    echo "::error::the archive holds something other than one chart named manifest" >&2
    verdict=1
  elif ! diff -r --exclude=Chart.yaml "$published/manifest" "$local_tree/manifest" >&2; then
    verdict=1
  elif [ "$(yq -o=json -I=0 'sort_keys(..)' "$published/manifest/Chart.yaml")" != "$(yq -o=json -I=0 'sort_keys(..)' "$local_tree/manifest/Chart.yaml")" ]; then
    echo "::error::the archive's Chart.yaml is not the commit's" >&2
    verdict=1
  fi
  rm -rf "$work"
  return "$verdict"
}
