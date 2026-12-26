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
# outside: TypeScript names its stage in both the runner and local proof. Test output can quote "nothing ran".
proven() {
  local stage
  case "$1" in
    Lint) stage="check" ;;
    Test) stage="test" ;;
    Mutation) stage="mutation" ;;
    *) return 1 ;;
  esac
  awk -v stage="$stage" '
    $0 == "▸ typescript " stage ", proven green" { hit = 1; exit }
    /✓ Proven green:/ {
      gsub(/\033\[[0-9;]*m/, "")
      if (index($0, " TYPESCRIPT  ✓ Proven green: this tree passed `typescript " stage "` at ") == 1 &&
          /; nothing ran, and --cold runs it again$/) { hit = 1; exit }
    }
    END { exit !(hit || (NR == 1 && $0 == "nothing ran")) }
  ' "$2"
}

cached=false
if [ "$status" -eq 0 ] && proven "$name" "$log"; then cached=true; fi
outcome=success
if ((status != 0)); then outcome=failure; fi
record "$name" "$outcome" "$((SECONDS - start))" "$cached" ""
exit "$status"
