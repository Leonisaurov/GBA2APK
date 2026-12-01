#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
d=$(mktemp -d)
trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/ram-mixer-pcm.js" "$d"
node "$root/tools/recompiler.js" "$d/stub.gba" 160 --java-dir "$d/stub" \
    --profile "$root/tools/profile-empty.json" --no-cartridge
for fixture in "$d"/pcm-*; do
  read -r -a expected <"$fixture/expected"
  "${j}javac" --release 8 -d "$fixture/classes" "$d/stub/"*.java "$fixture/NativeRamMixerPcm.java" \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/RamMixerPcmProbe.java"
  "${j}java" -cp "$fixture/classes" com.gba2apk.game.RamMixerPcmProbe "${expected[@]}"
done
