#!/usr/bin/env bash
# The host advances device clocks; the translated guest constructs and schedules the resource.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/ram-packed-obj-dma.js" "$d/guest.gba"
node "$root/tools/recompiler.js" "$d/guest.gba" 120 --java-dir "$d/code" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --bios-visual --audit "$d/audit.json"
[[ ! -e "$d/code/NativeBiosVisual.java" ]]
rm "$d/guest.gba"
"${j}javac" --release 8 -d "$d/classes" "$d/code/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/RamPackedObjDmaProbe.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.RamPackedObjDmaProbe
