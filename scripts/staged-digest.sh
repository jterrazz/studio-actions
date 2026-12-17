#!/usr/bin/env bash
# invariant: Build, Scan and Deploy use the same checkout and immutable artifact.
set -euo pipefail
stage=$1
commit=$(git rev-parse HEAD)
[[ "$commit" =~ ^[0-9a-f]{40}$ ]]
cmp -s "$stage/commit" <(printf '%s\n' "$commit") || {
    echo '::error::Staged image belongs to a different commit' >&2
    exit 1
}
digest=$(cat "$stage/digest")
if ! [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || ! cmp -s "$stage/digest" <(printf '%s\n' "$digest"); then
    echo '::error::Expected one staged sha256 digest' >&2
    exit 1
fi
printf '%s\n' "$digest"
