#!/usr/bin/env bash
# hazard: for one release, the founder may still be copying either key in studio-ci.
: "${REGISTRY_PUSH_USERNAME:=${DOCKER_REGISTRY_USERNAME:?missing registry push username}}"
: "${REGISTRY_PUSH_PASSWORD:=${DOCKER_REGISTRY_PASSWORD:?missing registry push password}}"
