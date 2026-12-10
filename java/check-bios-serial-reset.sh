#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'NODE'
const fs=require("node:fs"),dir=process.argv[2];
for(const [name,thumb,start] of [["arm",false,0x220],["thumb",true,0x282]]){
    const r=Buffer.alloc(0x360);
    r.writeUInt32LE(0xea00007e,0);r[0xb2]=0x96;
    r.writeUInt32LE(0xe59fc000,0x200);r.writeUInt32LE(0xe12fff1c,0x204);
    r.writeUInt32LE(0x08000000+start+Number(thumb),0x208);
    if(thumb){r.writeUInt16LE(0xdf01,start);r.writeUInt16LE(0xe7fe,start+2);}
    else{r.writeUInt32LE(0xef010000,start);r.writeUInt32LE(0xeafffffe,start+4);}
    fs.writeFileSync(dir+"/"+name+".gba",r);
}
NODE
for mode in arm thumb; do
    node "$root/tools/recompiler.js" "$d/$mode.gba" 30 --java-dir "$d/$mode" \
        --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/$mode/classes" "$d/$mode/"*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BiosSerialResetProbe.java"
    rm "$d/$mode.gba"
    "${j}java" -cp "$d/$mode/classes" com.gba2apk.game.BiosSerialResetProbe "$mode"
done
