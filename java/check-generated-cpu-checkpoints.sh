#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/test.gba" "$d/profile.json" <<'NODE'
const fs=require("node:fs"), b=Buffer.alloc(0x138);
b.writeUInt32LE(0xea00002e);b[0xb2]=0x96;
[0xe5810000,0xe2800001,0xe5810004,0xe12fff12].forEach((w,i)=>b.writeUInt32LE(w,0xc0+i*4));
[0x6018,0x3001,0x6058,0xe7fe].forEach((w,i)=>b.writeUInt16LE(w,0x100+i*2));
// Unsupported prefix + valid store: reject the whole block on checkpoint path.
[0xe3a0002a,0xe5810008,0xeafffffe].forEach((w,i)=>b.writeUInt32LE(w,0x110+i*4));
[0xe5810000,0xe12fff12].forEach((w,i)=>b.writeUInt32LE(w,0x120+i*4));
[0xe5854000,0xe12fff12].forEach((w,i)=>b.writeUInt32LE(w,0x128+i*4));
fs.writeFileSync(process.argv[2],b);
fs.writeFileSync(process.argv[3],JSON.stringify({seeds:[{addr:0x08000100,thumb:true},{addr:0x08000110,thumb:false},{addr:0x08000120,thumb:false},{addr:0x08000128,thumb:false}],relocations:[]}));
NODE
node "$root/tools/recompiler.js" "$d/test.gba" 60 --java-dir "$d/base" --profile "$d/profile.json" --no-cartridge
node "$root/tools/recompiler.js" "$d/test.gba" 60 --java-dir "$d/gen" --profile "$d/profile.json" --no-cartridge --cpu-checkpoints
! grep -q runCheckpoint "$d/base/Program.java"
"${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/GeneratedCpuCheckpointProbe.java"
rm "$d/test.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.GeneratedCpuCheckpointProbe
