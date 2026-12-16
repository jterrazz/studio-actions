#!/usr/bin/env bash
# invariant: anonymous /v2/ reaches the authenticated registry over verified TLS.
set -eu
for attempt in 1 2 3; do
    code=$(curl -s -o /dev/null --max-time 8 --connect-timeout 4 -w '%{http_code}' "https://$REGISTRY/v2/") || code=000
    [ "$code" != 401 ] || exit 0
    [ "$attempt" = 3 ] || sleep 2
done
echo "::error::Registry preflight expected HTTP 401, got $code"
exit 1
