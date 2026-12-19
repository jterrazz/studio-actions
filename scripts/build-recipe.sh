#!/usr/bin/env bash
set -euo pipefail
for value in "$DOCKERFILE" "$ENTRY" "$HEALTH" "$CONTENT" "$TRIM" "$BYTECODE"; do
  [[ $value != *$'\n'* && $value != *$'\r'* ]] || exit 1
done
if [[ -z $ENTRY ]]; then
  printf 'file=%s\n' "$DOCKERFILE" >> "$GITHUB_OUTPUT"
  exit 0
fi
[[ $ENTRY =~ ^[a-zA-Z0-9._/-]+$ && $HEALTH =~ ^/[a-zA-Z0-9._/-]*$ && $CONTENT =~ ^[a-zA-Z0-9._/-]*$ ]] || exit 1
[[ $TRIM =~ ^(true|false)$ && $BYTECODE =~ ^(true|false)$ ]] || exit 1
tools="$GITHUB_ACTION_PATH/bun"
{
  echo "file=$tools/Dockerfile"
  echo "contexts=studio-tools=$tools"
  echo "args<<END"
  echo "BUN_ENTRY=$ENTRY"
  echo "BUN_HEALTH=$HEALTH"
  echo "BUN_CONTENT=$CONTENT"
  echo "BUN_TRIM=$TRIM"
  echo "BUN_BYTECODE=$BYTECODE"
  echo END
} >> "$GITHUB_OUTPUT"
