#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/crt-resource-audit.js" --reentrancy "$d"
for variant in 0 1;do
    node "$root/tools/recompiler.js" "$d/reent-$variant.gba" 70 --java-dir "$d/$variant" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/$variant.json"
    node - "$d/$variant.json" <<'NODE'
const a=require("node:assert/strict"),r=require(process.argv[2]).staticRamData.partialCopies;
a.equal(r.length,1);a.equal(r[0].typedBytes,20);
NODE
    "${j}javac" --release 8 -d "$d/$variant/classes" "$d/$variant/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ReentrancyProbe.java"
    rm "$d/reent-$variant.gba"
    read -ra expected <"$d/reent-$variant.expected"
    "${j}java" -cp "$d/$variant/classes" com.gba2apk.game.ReentrancyProbe "${expected[@]}"
done
