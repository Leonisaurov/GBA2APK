#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/thumb-literal-transfer.js" "$d"
for input in "$d"/*.gba;do
    name=$(basename "$input" .gba)
    node "$root/tools/recompiler.js" "$input" 120 --java-dir "$d/$name" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$name.json"
    rm "$input"
    case "$name" in
        bx-*|mov-*|stack-*) positive=true;;
        *) positive=false;;
    esac
    node - "$d/$name.json" "$positive" <<'NODE'
const assert=require("node:assert/strict"),r=require(process.argv[2]),ok=process.argv[3]==="true";
assert.equal(r.findings.missingStaticEdges,0);
assert.equal(r.examples.indirect.length,ok?0:1);
assert.ok(ok?r.reachableEmittedBlocks>=3:r.reachableEmittedBlocks===2,r.reachableEmittedBlocks);
NODE
    if "$positive";then
        "${j}javac" --release 8 -d "$d/classes-$name" "$d/$name"/*.java \
            "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbLiteralTransferProbe.java"
        thumb=true; [[ "$name" == bx-arm ]] && thumb=false
        "${j}java" -cp "$d/classes-$name" com.gba2apk.game.ThumbLiteralTransferProbe "$thumb"
    fi
done
echo 'PASS seis puentes Thumb ejecutados sin ROM y cuatro destinos falsos rechazados por la auditoría'
