#!/usr/bin/env bash
# value: lodash is visible in the lock alone, and the health check runs it
# from the binary. The same image must contribute the glibc component.
set -euo pipefail
tools=actions/build-image/bun
docker buildx build --load --build-context "studio-tools=$tools" \
  --build-arg BUN_ENTRY=service.mjs --build-arg BUN_HEALTH=/ready --build-arg BUN_BYTECODE=true \
  -t studio-actions-compiled:test -f "$tools/Dockerfile" tests/fixtures/compiled
bash scripts/probe-image.sh studio-actions-compiled:test
scanner="$RUNNER_TEMP/trivy"
root=$PWD
cd tests/fixtures/compiled
bash "$root/scripts/scan.sh" studio-actions-compiled:test
jq -e 'any(.Results[]?.Vulnerabilities[]?; .VulnerabilityID=="CVE-2019-10744" and .FixedVersion=="4.17.12")' "$RUNNER_TEMP/trivy.json"
"$scanner" convert --quiet --format cyclonedx --output "$RUNNER_TEMP/test-bom.json" "$RUNNER_TEMP/trivy.json"
jq -e 'any(.components[]; .name=="libc6") and any(.components[]; .purl=="pkg:npm/lodash@4.17.11") and any(.components[]; .purl=="pkg:npm/is-number@7.0.0")' "$RUNNER_TEMP/test-bom.json"
