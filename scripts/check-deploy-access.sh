#!/usr/bin/env bash
# invariant: test the same IPv4 peer for the allowed API and both denied ports.
set -euo pipefail
host=${API_SERVER#https://}
peer=$(getent ahostsv4 "${host%:*}" | awk 'NR == 1 {print $1}')
test -n "$peer"
nc -4 -z -w 8 "$peer" 6443
echo "Cluster TCP 6443 reachable"
for port in 22 443; do
  if nc -4 -z -w 3 "$peer" "$port"; then
    echo "::error::Cluster TCP $port reachable"
    exit 1
  fi
  echo "Cluster TCP $port blocked"
done
