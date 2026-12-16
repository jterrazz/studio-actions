#!/usr/bin/env bash
# invariant: refuse an incomplete account before writing a netrc file or starting Helm.
: "${REGISTRY_PUSH_USERNAME:?missing registry push username}"
: "${REGISTRY_PUSH_PASSWORD:?missing registry push password}"
