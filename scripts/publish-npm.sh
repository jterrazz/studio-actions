#!/usr/bin/env bash
set -euo pipefail
root=$(pwd -P)
cd -P -- "$PUBLISH_DIRECTORY"
if [[ "$PWD" != "$root" && "$PWD" != "$root/"* ]]; then
  echo "The publish directory must stay inside the checkout." >&2
  exit 1
fi
if [[ ! -f package.json || -L package.json ]]; then
  echo "The publish directory must contain its own package.json." >&2
  exit 1
fi
node -e "const p = require('./package.json')
  if (p.private || !p.name || !p.version) throw Error('Expected a named, versioned, publishable package')"
name=$(node -p "require('./package.json').name")
version=$(node -p "require('./package.json').version")
if [[ "$PWD" != "$root" && "${GITHUB_REF_NAME#v}" != "$version" ]]; then
  echo "The release tag must match the assembled version $version." >&2
  exit 1
fi
provenance=--provenance
if [[ "$PRIVATE_REPOSITORY" == "true" ]]; then
  provenance=--provenance=false
fi
npm publish --access public "$provenance"
echo "## ✅ Published [\`$name@$version\`](https://www.npmjs.com/package/$name/v/$version)" >> "$GITHUB_STEP_SUMMARY"
