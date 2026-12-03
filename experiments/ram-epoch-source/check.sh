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
for dir in ram-epoch-source ram-epoch-dataflow compiler-holdout-ram-epochs;do
  cp -R "$root/experiments/$dir" "$stage/experiments/"
done
(
  cd "$stage"
  git apply --check --whitespace=error "$here/staged-compiler.patch"
  git apply --whitespace=error "$here/staged-compiler.patch"
)
BASELINE_ROOT="$root" bash "$stage/experiments/ram-epoch-source/staged-check.sh" "$clang" "$core"
