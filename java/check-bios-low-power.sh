#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'NODE'
const fs=require("node:fs"),dir=process.argv[2];
for(const [name,thumb] of [["arm",false],["thumb",true]]){
    const b=Buffer.alloc(0x280);
    b.writeUInt32LE(0xea00007e,0);b[0xb2]=0x96;
    b.writeUInt32LE(0xe59fc000,0x200);b.writeUInt32LE(0xe12fff1c,0x204);
    b.writeUInt32LE(0x08000220+Number(thumb),0x208);
    if(thumb)[0xdf03,0x2439,0xe7fe].forEach((op,i)=>b.writeUInt16LE(op,0x220+2*i));
    else [0xef030000,0xe3a04039,0xeafffffe].forEach((op,i)=>b.writeUInt32LE(op,0x220+4*i));
    b.writeUInt32LE(0x08000260+Number(thumb),0x230);
    if(thumb)[0xdf19,0xe7fe].forEach((op,i)=>b.writeUInt16LE(op,0x260+2*i));
    else [0xef190000,0xeafffffe].forEach((op,i)=>b.writeUInt32LE(op,0x260+4*i));
    fs.writeFileSync(dir+"/"+name+".gba",b);
}
NODE
for variant in arm thumb;do
    node "$root/tools/recompiler.js" "$d/$variant.gba" 30 --java-dir "$d/$variant" \
        --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/$variant/classes" "$d/$variant/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java" "$root/java/tests/BiosLowPowerProbe.java"
    rm "$d/$variant.gba"
    "${j}java" -cp "$d/$variant/classes" com.gba2apk.game.BiosLowPowerProbe "$variant" "$d/$variant.state"
done
