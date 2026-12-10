#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
bash "$root/factory/stage-compiler.sh" "$d"
node "$root/factory/tests/check-module-closure.js" "$d"
