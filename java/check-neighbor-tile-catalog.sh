#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/neighbor-tile-catalog.js" "$d"
for fixture in "$d/"*; do
    "${j}javac" --release 8 -d "$fixture" "$fixture/"*.java
    "${j}java" -cp "$fixture" com.gba2apk.game.Probe
done
mkdir "$d/ids"
node "$root/tools/tests/neighbor-tile-ids.js" "$d/ids"
for fixture in "$d/ids/"*; do
    "${j}javac" --release 8 -d "$fixture" "$fixture/"*.java
    "${j}java" -cp "$fixture" com.gba2apk.game.TileIdProbe
done
