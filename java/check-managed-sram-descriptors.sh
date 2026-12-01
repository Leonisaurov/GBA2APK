#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/managed-sram-descriptors.js" "$d"
for n in 0 1; do
    node "$root/tools/recompiler.js" "$d/managed-sram-$n.gba" 120 --java-dir "$d/g$n" \
       --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/a$n.json"
    node -e 'let p=require(process.argv[1]).coverage.typedModels.persistence;if(p.managedSramDescriptors!==1||p.managedSramReadSites!==4)process.exit(1)' "$d/a$n.json"
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ManagedSramDescriptorsProbe.java"
    rm "$d/managed-sram-$n.gba";read -r -a expected <"$d/managed-sram-$n.expect"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.ManagedSramDescriptorsProbe "${expected[@]}"
done
