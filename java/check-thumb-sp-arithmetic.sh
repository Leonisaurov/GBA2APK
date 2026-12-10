#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2],rom=Buffer.alloc(0x400+8*4352),seeds=[];
rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;
rom.writeUInt32LE(0xeafffffe,0x200);
for(let n=0;n<4352;n++){
    const off=0x400+8*n+2*(n&1);
    const opcode=n<4096?0xa000+n:0xb000+n-4096;
    rom.writeUInt16LE(opcode,off);rom.writeUInt16LE(0xe7fe,off+2);
    seeds.push("0x"+(0x08000001+off).toString(16));
}
fs.writeFileSync(dir+"/sp.gba",rom);
fs.writeFileSync(dir+"/seeds.json",JSON.stringify({seeds,relocations:[]}));
JS
node "$root/tools/recompiler.js" "$d/sp.gba" 10000 --java-dir "$d/generated" --profile "$d/seeds.json" --no-cartridge
rm "$d/sp.gba"
"${j}javac" --release 8 -d "$d/classes" "$d/generated/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbSpArithmeticVectors.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.ThumbSpArithmeticVectors
