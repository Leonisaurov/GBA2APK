#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/bios-visual-branches.js" "$d"
for variant in branch direct-branch; do
    for n in 0 1; do
        node "$root/tools/recompiler.js" "$d/bios-$variant-$n.gba" 64 --java-dir "$d/g$variant$n" \
          --profile "$root/tools/profile-empty.json" --no-cartridge --bios-visual
        "${j}javac" --release 8 -d "$d/c$variant$n" "$d/g$variant$n/"*.java \
          "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/BiosVisualBranchesProbe.java"
        rm "$d/bios-$variant-$n.gba"
        "${j}java" -cp "$d/c$variant$n" com.gba2apk.game.BiosVisualBranchesProbe "$n" "$variant"
    done
done
node "$root/tools/recompiler.js" "$d/bios-direct-incomplete.gba" 64 --java-dir "$d/incomplete" \
  --profile "$root/tools/profile-empty.json" --no-cartridge --bios-visual
test ! -e "$d/incomplete/NativeBiosVisual.java"
echo 'PASS both bounded branches select their own resource through the same SWI without ROM, with or without a wrapper'
