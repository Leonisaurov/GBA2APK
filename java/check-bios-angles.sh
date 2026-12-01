#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/bios-angles.js" "$d"
for variant in arm thumb;do
    node "$root/tools/recompiler.js" "$d/$variant.gba" 60 --java-dir "$d/$variant" \
        --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/$variant/classes" "$d/$variant/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BiosAnglesProbe.java"
    rm "$d/$variant.gba"
    "${j}java" -cp "$d/$variant/classes" com.gba2apk.game.BiosAnglesProbe "$d/vectors" "$variant"
done
