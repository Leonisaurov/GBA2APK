#!/usr/bin/env bash
# Stage source and runtime together; never patch the invoking checkout.
set -euo pipefail
[[ $# == 2 ]] || { echo 'Usage: check.sh CLANG TRUSTED_MGBA' >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
clang="$(realpath -e "$(command -v -- "$1")")"
core="$(realpath -e "$2")"
stage="$(mktemp -d)"
trap 'rm -rf -- "$stage"' EXIT
mkdir -p "$stage/experiments" "$stage/java"
cp -R "$root/tools" "$stage/"
cp -R "$root/java/src" "$stage/java/"
for dir in ram-epoch-api ram-epoch-source ram-epoch-dataflow compiler-holdout-ram-epochs;do
  cp -R "$root/experiments/$dir" "$stage/experiments/"
done
(
  cd "$stage"
  git apply --check --whitespace=error "$root/experiments/ram-epoch-source/staged-compiler.patch"
  git apply --whitespace=error "$root/experiments/ram-epoch-source/staged-compiler.patch"
  git apply --check --whitespace=error "$here/compiler-api.patch"
  git apply --whitespace=error "$here/compiler-api.patch"
  git apply --check --whitespace=error "$here/runtime.patch"
  git apply --whitespace=error "$here/runtime.patch"
  cp "$here/EpochDescriptor.java" java/src/com/gba2apk/game/
  cp "$here/emit.js" experiments/ram-epoch-source/emit.js
)
BASELINE_ROOT="$root" bash "$stage/experiments/ram-epoch-api/staged-check.sh" "$clang" "$core"
