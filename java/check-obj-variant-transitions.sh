#!/usr/bin/env bash
# Diagnostic rendering after translated guest writes, not an Android or timing test.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/obj-variant-transitions.js" "$d/guest.gba"
node "$root/tools/recompiler.js" "$d/guest.gba" 120 --java-dir "$d/code" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/audit.json"
rm "$d/guest.gba"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
"${compiler[@]}" -d "$d/classes" "$d/code/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ObjVariantTransitionsProbe.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.ObjVariantTransitionsProbe
