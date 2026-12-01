#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/forced-resource-variants.js" "$d"
for variant in arm thumb;do
    node "$root/tools/recompiler.js" "$d/$variant.gba" 120 --java-dir "$d/$variant" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --bios-visual --audit "$d/$variant.audit"
    "${j}javac" --release 8 -d "$d/$variant/classes" "$d/$variant/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ForcedResourceVariantsProbe.java"
    rm "$d/$variant.gba"
    read -ra expected <"$d/$variant.expected"
    "${j}java" -cp "$d/$variant/classes" com.gba2apk.game.ForcedResourceVariantsProbe "${expected[@]}"
done
