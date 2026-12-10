#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/mode3-coordinate-grid.js" "$d/stub.gba" --indexed
node "$root/tools/recompiler.js" "$d/stub.gba" 128 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --typed-crt --no-cartridge
if command -v "${j}javac" >/dev/null; then
    jc=("${j}javac" --release 8)
else
    jc=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
"${jc[@]}" -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/Mode3IndexedCoordinatesProbe.java"
rm "$d/stub.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.Mode3IndexedCoordinatesProbe
