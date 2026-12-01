#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'NODE'
const fs=require("node:fs"),dir=process.argv[2];
for(const [name,thumb] of [["arm",false],["thumb",true]]){
    const b=Buffer.alloc(0x250);
    b.writeUInt32LE(0xea00007e,0); b[0xb2]=0x96;
    b.writeUInt32LE(0xe59fc000,0x200);b.writeUInt32LE(0xe12fff1c,0x204);
    b.writeUInt32LE(0x08000220+Number(thumb),0x208);
    if(thumb){b.writeUInt16LE(0xdf01,0x220);b.writeUInt16LE(0xe7fe,0x222);}
    else {b.writeUInt32LE(0xef010000,0x220);b.writeUInt32LE(0xeafffffe,0x224);}
    fs.writeFileSync(dir+"/"+name+".gba",b);
}
NODE
for variant in arm thumb;do
    node "$root/tools/recompiler.js" "$d/$variant.gba" 30 --java-dir "$d/$variant" \
        --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/$variant/classes" "$d/$variant/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BiosResetProbe.java"
    rm "$d/$variant.gba"
    "${j}java" -cp "$d/$variant/classes" com.gba2apk.game.BiosResetProbe "$variant"
done
