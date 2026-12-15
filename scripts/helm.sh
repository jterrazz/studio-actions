#!/usr/bin/env bash
# hazard: the binary, pinned by version and checksum, as Trivy and hadolint are: the helm that
# renders a manifest in Check is the helm that installs it in Deploy, whatever the runner image
# carries. Renovate moves the version (renovate.json); the checksums move by hand with it, from
# https://get.helm.sh/helm-<version>-linux-<arch>.tar.gz.sha256sum, and Self-test is red until they do.
# Sourced: it defines HELM, the binary's path. A machine that is no runner names its own first.
if [ -x "${HELM:-}" ]; then return 0; fi
helm_version="v4.3.1"
case "$(uname -m)" in
  aarch64 | arm64) helm_arch=arm64 helm_sha256="8cf8f66ecbc252ac8f7f06cca68aba88508ddfde3a6a34feb1678ad1694b4f88" ;;
  *) helm_arch=amd64 helm_sha256="0403a88ae20913d11b10a2467b50087721fea7581736da6b9d3992f5357fe54b" ;;
esac
HELM="$RUNNER_TEMP/helm-$helm_version/linux-$helm_arch/helm"
if [ ! -x "$HELM" ]; then
  helm_archive="$RUNNER_TEMP/helm-$helm_version.tar.gz"
  curl -fsSL -o "$helm_archive" "https://get.helm.sh/helm-${helm_version}-linux-${helm_arch}.tar.gz"
  echo "${helm_sha256}  $helm_archive" | sha256sum --check --quiet
  mkdir -p "$RUNNER_TEMP/helm-$helm_version"
  tar -xzf "$helm_archive" -C "$RUNNER_TEMP/helm-$helm_version" "linux-$helm_arch/helm"
fi
export HELM
