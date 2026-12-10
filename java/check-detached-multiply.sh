#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/detached-multiply-vectors.js" "$d"
node "$root/tools/recompiler.js" "$d/multiply.gba" 450 --java-dir "$d/gen" --profile "$d/multiply.json" --no-cartridge
"${j}javac" --release 8 -d "$d/classes" "$d"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/DetachedMultiplyVectors.java"
"${CC:-cc}" -std=c99 -O2 -Wall -Wextra "$root/java/tests/DetachedMultiplyOracle.c" -o "$d/oracle"
rm "$d/multiply.gba"
"$d/oracle" < "$d/vectors" > "$d/reference"
"${j}java" -Xmx192m -cp "$d/classes" com.gba2apk.game.DetachedMultiplyVectors "$d/vectors" > "$d/actual"
diff -u "$d/reference" "$d/actual"
printf 'PASS %s multiplicaciones ARM y Thumb: resultados y banderas definidas coinciden con C\n' "$(wc -l < "$d/reference")"
