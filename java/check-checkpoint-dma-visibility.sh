#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/guest.gba" <<'NODE'
const fs=require("node:fs"),b=Buffer.alloc(0x120);
b.writeUInt32LE(0xea00002e);b[0xb2]=0x96;
for(let i=0;i<10;i++)b.writeUInt32LE(0xe5810000,0xc0+i*4); // STR r0,[r1]
b.writeUInt32LE(0xe12fff12,0xe8); // BX r2; first Thumb dispatch is observer boundary.
b.writeUInt16LE(0xe7fe,0x100);
fs.writeFileSync(process.argv[2],b);
NODE
printf '%s\n' '{"seeds":[{"addr":134217984,"thumb":true}],"relocations":[]}' > "$d/profile.json"
node "$root/tools/recompiler.js" "$d/guest.gba" 40 --java-dir "$d/gen" \
    --profile "$d/profile.json" --no-cartridge --cpu-checkpoints
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
"${compiler[@]}" -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/holdout/CheckpointDmaVisibilityProbe.java"
rm "$d/guest.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.CheckpointDmaVisibilityProbe
