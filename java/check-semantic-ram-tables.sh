#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/indexed-halfword-grid.js" "$d"
node "$root/tools/tests/stack-thumb-table.js" "$d"
"${j}javac" --release 8 -d "$d/classes" "$d/"*.java "$root/java/tests/SemanticRamTablesProbe.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.SemanticRamTablesProbe
