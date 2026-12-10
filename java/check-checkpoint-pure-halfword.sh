#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/guest.gba" <<'NODE'
const fs=require("node:fs"),b=Buffer.alloc(0x168);
b.writeUInt32LE(0xea00002e);b[0xb2]=0x96;
[0xe1d100b4,0xe12fff13].forEach((w,i)=>b.writeUInt32LE(w,0xc0+i*4));
[0x888a,0xe7fe].forEach((w,i)=>b.writeUInt16LE(w,0x100+2*i));
[0x11d100b4,0xe1f100b4,0xe1d100f4,0xe19100b2].forEach((w,i)=>{
    b.writeUInt32LE(w,0x120+i*16);b.writeUInt32LE(0xe12fff13,0x124+i*16);
});
fs.writeFileSync(process.argv[2],b);
NODE
node - "$d/profile.json" <<'NODE'
require("fs").writeFileSync(process.argv[2],JSON.stringify({seeds:[{addr:0x08000100,thumb:true},...[0x120,0x130,0x140,0x150].map(x=>({addr:0x08000000+x,thumb:false}))],relocations:[]}));
NODE
node "$root/tools/recompiler.js" "$d/guest.gba" 40 --java-dir "$d/gen" \
    --profile "$d/profile.json" --no-cartridge --cpu-checkpoints
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8); fi
"${compiler[@]}" -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/holdout/CheckpointPureHalfProbe.java"
rm "$d/guest.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.CheckpointPureHalfProbe
