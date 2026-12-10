#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
mkdir "$d/legacy" "$d/cfg"
node "$root/tools/tests/compact-action-lists.js" "$d/legacy"
node "$root/tools/tests/compact-action-lists.js" "$d/cfg" --cfg
for fixture in "$d/"*/*; do
    "${j}javac" --release 8 -d "$fixture" "$fixture/"*.java
    "${j}java" -cp "$fixture" com.gba2apk.game.ActionProbe
done
