#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/detached-bus-vectors.js" "$d"
node "$root/tools/recompiler.js" "$d/mem.gba" 120 --java-dir "$d/gen" --profile "$d/mem.json" --no-cartridge
"${j}javac" --release 8 -d "$d/classes" "$d"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/DetachedBusVectors.java"
"${CC:-cc}" -std=c99 -O2 "$root/java/tests/DetachedBusOracle.c" -o "$d/oracle"
rm "$d/mem.gba"
"$d/oracle" < "$d/mem.txt" > "$d/reference"
"${j}java" -cp "$d/classes" com.gba2apk.game.DetachedBusVectors "$d/mem.txt" > "$d/actual"
diff -u "$d/reference" "$d/actual"
printf 'PASS %s accesos ARM/Thumb: estado de RAM y registro idéntico al oráculo C\n' "$(wc -l < "$d/reference")"
