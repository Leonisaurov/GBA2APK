#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2],rom=Buffer.alloc(0xa00),relocations=[];
rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;rom.writeUInt32LE(0xeafffffe,0x200);
const cases=[[0xf001,0x2447,2],[0xf7ff,0x2447,2],[0xf001,0xf820,2],[0xf7ff,0xf830,2],
    [0xf000,0xf802,4],[0xf7ff,0xfbff,4],[0xf001,0x2447,1],[0xf000,0xf801,2]];
cases.forEach(([hi,next,len],i)=>{
    const from=0x400+16*i;
    rom.writeUInt16LE(hi,from);
    rom.writeUInt16LE(next,from+2);
    rom.writeUInt16LE(0xe7fe,from+4);
    relocations.push({rom:(0x08000000+from).toString(16),iwram:(0x03003580+0x20*i).toString(16),
        len:len.toString(16),thumb:true});
    if(i===7)relocations.push({rom:(0x08000000+from+2).toString(16),
        iwram:(0x03003580+0x20*i+2).toString(16),len:"2",thumb:true});
});
fs.writeFileSync(dir+"/align.gba",rom);
fs.writeFileSync(dir+"/profile.json",JSON.stringify({seeds:[],preciseRelocation:true,relocations}));
JS
node "$root/tools/recompiler.js" "$d/align.gba" 150 --java-dir "$d/generated" --profile "$d/profile.json"
"${j}javac" --release 8 -d "$d/classes" "$d/generated/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbReliftLinkBoundary.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.ThumbReliftLinkBoundary "$d/align.gba"
