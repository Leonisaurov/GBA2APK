#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/bios-visual-branches.js" "$d"
for n in 0 1; do
    node "$root/tools/recompiler.js" "$d/bios-branch-$n.gba" 64 --java-dir "$d/g$n" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --bios-visual
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java \
      "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/BiosVisualBranchesProbe.java"
    rm "$d/bios-branch-$n.gba"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.BiosVisualBranchesProbe "$n"
done
echo 'PASS both bounded branches select their own resource through the same BIOS wrapper without ROM'
