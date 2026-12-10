#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
d=$(mktemp -d)
trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/java/tests/fixture.js" "$d/fixture.gba"
node "$root/tools/recompiler.js" "$d/fixture.gba" 120 --java-dir "$d/gen" \
    --profile "$root/tools/tests/host_profile.json" --no-cartridge
"${j}javac" --release 8 -d "$d/classes" "$d"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/ArmThumbMmioTimerProbe.java"
rm "$d/fixture.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.ArmThumbMmioTimerProbe
