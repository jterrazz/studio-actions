#!/usr/bin/env bash
# invariant: sign the exact digest, source, caller and run with both evidence hashes.
# A replay from another run or a different checkout fails before Helm gets control.
set -euo pipefail
phase="compare checkout and digest"
trap 'echo "::error::Could not $phase" >&2' ERR
mode=$1
image=$2
dir=$3
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
digest=$(bash "$here/staged-digest.sh" "$RUNNER_TEMP/studio-stage")
[[ $image =~ ^registry\.internal\.jterrazz\.com/[a-z][a-z0-9-]*@sha256:[0-9a-f]{64}$ && $image == *@"$digest" ]]
mkdir -p "$dir"
sbom="$dir/sbom.cdx.json"
provenance="$dir/provenance.json"
if [[ $mode == sign ]]; then
  phase="generate the CycloneDX inventory"
  # invariant: inventory exactly what passed the gate, including compiled dependencies.
  jq -e --arg image "$image" '.ArtifactName == $image' "$RUNNER_TEMP/trivy.json" >/dev/null
  "$RUNNER_TEMP/trivy" convert --quiet --format cyclonedx --output "$sbom" "$RUNNER_TEMP/trivy.json"
  phase="read BuildKit metadata from the staged image"
  cp "$RUNNER_TEMP/studio-stage/provenance.json" "$provenance"
fi
phase="validate the CycloneDX components"
jq -e '.bomFormat == "CycloneDX" and (.components | length > 0)' "$sbom" >/dev/null
phase="validate BuildKit provenance"
jq -e 'any(.. | objects; (.buildType? // "") | startswith("https://mobyproject.org/buildkit"))' "$provenance" >/dev/null
phase="bind the inventory and build hashes"
hash() { sha256sum "$1" | cut -d" " -f1; }
source_sha=$(git rev-parse HEAD)
inventory=$(hash "$sbom")
build=$(hash "$provenance")
statement="$RUNNER_TEMP/studio-release.json"
jq -cnS --arg image "$image" --arg commit "$source_sha" --arg repository "$GITHUB_REPOSITORY" \
  --arg run "$GITHUB_RUN_ID" --arg sbom "$inventory" --arg provenance "$build" \
  '{image:$image,commit:$commit,repository:$repository,run:$run,sbom:$sbom,provenance:$provenance}' > "$statement"
bundle="$dir/signature.sigstore.json"
[[ $mode == sign || $mode == verify ]]
if [[ $mode == verify ]]; then
  test -s "$bundle"
  cmp -s "$statement" "$dir/release.json"
fi
phase="install the pinned Cosign binary"
cosign="$RUNNER_TEMP/cosign"
arch=arm64
sha=bbb2ebc765f483cf9fac42da8763dddc2b55b350ee12ea0c44a520a6d6d52334
if [[ $(uname -m) == x86_64 ]]; then
  arch=amd64
  sha=318a99ade4156a0c4113aa983b46c0a0830fa7896a096c63121ee47b610a94c6
fi
curl -fsSL --retry 3 https://github.com/sigstore/cosign/releases/download/v3.1.6/cosign-linux-$arch -o "$cosign"
echo "$sha  $cosign" | sha256sum --check --quiet
chmod 700 "$cosign"
if [[ $mode == sign ]]; then
  cp "$statement" "$dir/release.json"
  phase="sign the release statement"
  "$cosign" sign-blob --yes --bundle "$bundle" "$statement"
fi
cmp -s "$statement" "$dir/release.json"
phase="verify the release identity and signature"
"$cosign" verify-blob --bundle "$bundle" \
  --certificate-identity-regexp '^https://github\.com/jterrazz/studio-actions/\.github/workflows/deploy\.yaml@[a-f0-9]{40}$' \
  --certificate-oidc-issuer https://token.actions.githubusercontent.com \
  --certificate-github-workflow-repository "$GITHUB_REPOSITORY" \
  --certificate-github-workflow-sha "$GITHUB_SHA" "$statement"
