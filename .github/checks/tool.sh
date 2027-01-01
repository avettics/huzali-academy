#!/usr/bin/env bash
# Gets one checking tool into $RUNNER_TEMP/tools. Exactly this file, or nothing.
set -euo pipefail
case "${1:-}" in
  gitleaks)
    address=https://github.com/gitleaks/gitleaks/releases/download/v8.30.1/gitleaks_8.30.1_linux_x64.tar.gz
    sum=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb ;;
  actionlint)
    address=https://github.com/rhysd/actionlint/releases/download/v1.7.12/actionlint_1.7.12_linux_amd64.tar.gz
    sum=8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8 ;;
  zizmor)
    address=https://github.com/zizmorcore/zizmor/releases/download/v1.34.0/zizmor-x86_64-unknown-linux-gnu.tar.gz
    sum=00033f081cb32597a3b65c1eb127d463fa2ea3a568ff3f0c0a0b7eeb4c0fed50 ;;
  *)
    echo "Unknown tool: ${1:-}" >&2
    exit 1 ;;
esac
folder="${RUNNER_TEMP:?}/tools"
mkdir -p "$folder"
curl --fail --silent --show-error --location --retry 3 --output "$folder/$1.tar.gz" "$address"
echo "$sum  $folder/$1.tar.gz" | sha256sum --check --strict
tar -xzf "$folder/$1.tar.gz" -C "$folder" "$1"
