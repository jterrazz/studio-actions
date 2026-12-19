#!/usr/bin/env bash
# invariant: run the pushed arm64 image by digest with no credentials, mounts
# or outbound network. Missing probes and failed starts both block promotion.
set -euo pipefail
image=$1
container=$(docker run -d --rm --platform linux/arm64 --read-only --network none \
  --cap-drop ALL --security-opt no-new-privileges "$image")
trap 'docker stop -t 1 "$container" >/dev/null 2>&1 || true' EXIT
[[ $(docker inspect --format '{{.Config.User}}' "$container") == 65532:65532 ]]
for _ in {1..20}; do
  [[ $(docker inspect --format '{{.State.Running}}' "$container") == true ]] || break
  if docker exec "$container" /app/server --healthcheck >/dev/null 2>&1; then exit 0; fi
  sleep 1
done
echo '::error::Compiled image failed its read-only health check' >&2
exit 1
