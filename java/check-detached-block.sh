#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/detached-block-vectors.js" "$d"
node "$root/tools/recompiler.js" "$d/block.gba" 640 --java-dir "$d/gen" --profile "$d/block.json" --no-cartridge
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
"${compiler[@]}" -d "$d/classes" "$d"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/DetachedBlockVectors.java"
"${CC:-cc}" -std=c99 -O2 "$root/java/tests/DetachedBlockOracle.c" -o "$d/oracle"
rm "$d/block.gba"
"$d/oracle" < "$d/vectors" > "$d/reference"
"${j}java" -cp "$d/classes" com.gba2apk.game.DetachedBlockVectors "$d/vectors" > "$d/actual"
diff -u "$d/reference" "$d/actual"
printf 'PASS %s transferencias múltiples: RAM, PC, SP, registros y orden de palabras coinciden con C\n' "$(wc -l < "$d/reference")"
