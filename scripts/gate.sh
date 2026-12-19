#!/usr/bin/env bash
# invariant: a gate emits one receipt, including cached and explicitly disabled passes.
set -euo pipefail

record() {
  jq -nc --arg name "$1" --arg outcome "$2" --argjson seconds "$3" --argjson cached "$4" --arg note "$5" \
    '{name: $name, outcome: $outcome, seconds: $seconds, cached: $cached} + (if $note == "" then {} else {note: $note} end)' \
    >> "$STUDIO_CHECK_DIR/gates.jsonl"
}

if [ "$1" = "--off" ]; then
  record "$2" off 0 false "$3"
  echo "$2: $3"
  exit 0
fi

name="$1"
shift
log="$STUDIO_CHECK_DIR/$name.log"
start=$SECONDS
set +e
"$@" 2>&1 | tee "$log"
results=("${PIPESTATUS[@]}")
set -e
status=${results[0]}
if ((results[1] != 0)); then status=1; fi
cached=false
# outside: @jterrazz/typescript says "nothing ran" when it proves a gate from the tree's cached verdict.
if [ "$status" -eq 0 ] && grep -q 'nothing ran' "$log"; then cached=true; fi
outcome=success
if ((status != 0)); then outcome=failure; fi
record "$name" "$outcome" "$((SECONDS - start))" "$cached" ""
exit "$status"
