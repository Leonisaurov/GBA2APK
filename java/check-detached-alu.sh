#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/detached-alu-vectors.js" "$d"
node "$root/tools/recompiler.js" "$d/alu.gba" 120 --java-dir "$d/gen" --profile "$d/alu.json" --no-cartridge
"${j}javac" --release 8 -d "$d/classes" "$d"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/DetachedAluVectors.java"
"${CC:-cc}" -std=c99 -O2 "$root/java/tests/DetachedAluOracle.c" -o "$d/oracle"
rm "$d/alu.gba"
"$d/oracle" < "$d/vectors.txt" > "$d/reference"
"${j}java" -cp "$d/classes" com.gba2apk.game.DetachedAluVectors "$d/vectors.txt" > "$d/actual"
diff -u "$d/reference" "$d/actual"
printf 'PASS %s estados ARM/Thumb: registros y NZCV idénticos al oráculo C\n' "$(wc -l < "$d/reference")"
