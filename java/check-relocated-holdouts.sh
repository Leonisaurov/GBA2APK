#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/relocated-holdouts.js" "$d"
for rom in "$d"/layout-*.gba;do
    name="${rom%.gba}";
    node "$root/tools/recompiler.js" "$rom" 160 --java-dir "$name" --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$name/classes" "$name/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/RelocatedHoldoutsProbe.java"
    rm "$rom"
    read -r -a spec < "$name.expect"
    "${j}java" -cp "$name/classes" com.gba2apk.game.RelocatedHoldoutsProbe "${spec[@]}"
done
