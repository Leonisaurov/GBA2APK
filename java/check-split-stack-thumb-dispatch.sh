#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/split-stack-thumb-dispatch.js" "$d"
for layout in 0 1; do
    "${j}javac" --release 8 -d "$d/$layout" "$d/$layout/"*.java
    "${j}java" -cp "$d/$layout" com.gba2apk.game.StackSplitProbe
done
