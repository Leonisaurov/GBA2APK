#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/crt-resource-audit.js" "$d/input.gba"
node "$root/tools/recompiler.js" "$d/input.gba" 120 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --resource-audit "$d/report.json"
"${j}javac" --release 8 -d "$d/classes" "$d"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/TypedCrtProbe.java"
rm "$d/input.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.TypedCrtProbe
