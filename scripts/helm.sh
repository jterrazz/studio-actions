#!/usr/bin/env bash
# hazard: the binary, pinned by version and checksum, as Trivy and hadolint are: the helm that
# renders a manifest in Check is the helm that installs it in Deploy, whatever the runner image
# carries. Renovate moves the version (renovate.json); the checksums move by hand with it, from
# https://get.helm.sh/helm-<version>-linux-<arch>.tar.gz.sha256sum, and Self-test is red until they do.
# Sourced: it defines HELM, the binary's path. A machine that is no runner names its own first.
if [ -x "${HELM:-}" ]; then return 0; fi
helm_version="v4.3.3"
case "$(uname -m)" in
  aarch64 | arm64) helm_arch=arm64 helm_sha256="4df87b2eb63600185b960efb3eb16524e4cc50a0165555943639fae4ca462637" ;;
  *) helm_arch=amd64 helm_sha256="6cdf79e68da335e67f615c89c9ff090ff4733dbfef5ee8fd5f93ffbdd7460656" ;;
esac
HELM="$RUNNER_TEMP/helm-$helm_version/linux-$helm_arch/helm"
if [ ! -x "$HELM" ]; then
  helm_archive="$RUNNER_TEMP/helm-$helm_version.tar.gz"
  # hazard: Manifest sources this file in an OR list, where Bash ignores errexit.
  curl -fsSL -o "$helm_archive" "https://get.helm.sh/helm-${helm_version}-linux-${helm_arch}.tar.gz" || return 1
  echo "${helm_sha256}  $helm_archive" | sha256sum --check --quiet || return 1
  mkdir -p "$RUNNER_TEMP/helm-$helm_version" || return 1
  tar -xzf "$helm_archive" -C "$RUNNER_TEMP/helm-$helm_version" "linux-$helm_arch/helm" || return 1
fi
export HELM
