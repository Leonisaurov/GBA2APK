#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" "$root" <<'JS'
const fs=require("node:fs"),assert=require("node:assert/strict"),dir=process.argv[2],probe=require(process.argv[3]+"/tools/mono-glyph-lowering");
for(let i=0;i<3;i++){
    const start=0x190+i*44,font=start+36,consumer=0x120+i*12,entry=0xe0+i*12,b=Buffer.alloc(font+768);
    const w=(p,v)=>b.writeUInt32LE(v>>>0,p),bl=(p,target)=>w(p,0xeb000000|(((target-p-8)/4)&0xffffff));
    w(0,0xea000000|(entry-8)/4);b[0xb2]=0x96;
    bl(entry,start);w(entry+4,0xeafffffe);
    [0xe92d4001,0xe5882000,0xe5883004,0xe8bd8001].forEach((v,j)=>w(consumer+4*j,v));
    [0xe92d400e,0xe2422020,0xe1a02182,0xe28f3010,0xe0833002,0xe893000c,0,0xe2800008,0xe8bd800e]
        .forEach((v,j)=>w(start+4*j,v));
    bl(start+24,consumer);
    for(let c=1;c<96;c++){
        w(font+8*c,0xaa000000|(c<<8)|i);w(font+8*c+4,0x55000000|(i<<16)|c);
    }
    assert.equal(probe.findPacked(b).length,1);
    for(const offset of [start+4,start+28,font]){
        const m=Buffer.from(b);m.writeUInt32LE(1,offset);assert.equal(probe.findPacked(m).length,0);
    }
    assert.equal(probe.findPacked(Buffer.concat([b,Buffer.alloc(4)])).length,0);
    fs.writeFileSync(`${dir}/packed-${i}.gba`,b);
}
JS
for n in 0 1 2;do
    node "$root/tools/recompiler.js" "$d/packed-$n.gba" 80 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge --mono-glyphs
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/PackedGlyphProbe.java"
    rm "$d/packed-$n.gba"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.PackedGlyphProbe "$n"
done
