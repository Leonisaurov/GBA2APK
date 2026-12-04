#!/usr/bin/env bash
# Focused Java-only regression; does not launch the translated synthetic ROM.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
javac=("${j}javac" --release 8)
if ! command -v "${j}javac" >/dev/null; then
    javac=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
mkdir "$d/generated"
node "$root/tools/tests/direct-sound-gain-fixture.js" "$d"
node "$root/tools/recompiler.js" "$d/timer-ab-left-right.gba" 180 --java-dir "$d/generated" \
  --profile "$root/tools/profile-empty.json" --no-cartridge
"${javac[@]}" -d "$d/classes" "$d"/generated/*.java \
  "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/DirectSoundDacHoldProbe.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.DirectSoundDacHoldProbe
