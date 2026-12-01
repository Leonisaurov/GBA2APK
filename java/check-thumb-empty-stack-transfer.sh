#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2],rom=Buffer.alloc(0x800),seeds=[];
rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xeafffffe,0x200);
const opcodes=[0xb400,0xb500,0xb401,0xbc00,0xbd00,0xbc01];
for(let n=0;n<opcodes.length;n++)for(let phase=0;phase<2;phase++){
    const off=0x400+n*16+phase*10;
    rom.writeUInt16LE(opcodes[n],off);
    rom.writeUInt16LE(0x4642,off+2); // must not execute after either kind of POP to PC
    rom.writeUInt16LE(0xe7fe,off+4);
    seeds.push(0x08000001+off);
}
for(const off of [0x500,0x600]){
    rom.writeUInt16LE(0x2477,off);
    rom.writeUInt16LE(0xe7fe,off+2);
    seeds.push(0x08000001+off);
}
fs.writeFileSync(dir+"/stack.gba",rom);
fs.writeFileSync(dir+"/seeds.json",JSON.stringify({seeds,relocations:[]}));
JS
node "$root/tools/recompiler.js" "$d/stack.gba" 180 --java-dir "$d/generated" --profile "$d/seeds.json" --no-cartridge
rm "$d/stack.gba"
"${j}javac" --release 8 -d "$d/classes" "$d/generated/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbEmptyStackTransfer.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.ThumbEmptyStackTransfer
