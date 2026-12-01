#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2];
for(let i=0;i<4;i++){
    const b=Buffer.alloc(0x400),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const entry=0x100+i*0x30,t=0x1a0+(i&1)*0x24;
    w(0,0xea000000|(entry-8)/4);b[0xb2]=0x96;
    if(i<2){
        const reg=2+i,base=9+i,offset=i?16:0;
        w(entry,0xe28f0000|(reg<<12)|(t-entry-8));w(entry+4,0xe5000000|(base<<16)|(reg<<12)|offset);
        w(entry+8,(i?0xe510f000:0xe490f020)|(base<<16)|offset);
        w(t,0xe3a07000|0x60+i);w(t+4,0xeafffffe);
    }else{
        const r=i+1,start=entry+20,target=t&~3;
        w(entry,0xe59f0000);w(entry+4,0xe12fff10);w(entry+8,0x08000000+start+1);
        h(start,0xa000|(r<<8)|((target-((start+4)&~3))/4));
        h(start+2,i===2?0x1c00|(r<<3)|r:0x3001|(r<<8));h(start+4,0x4686|(r<<3));
        const mask=1<<(i-2);
        h(start+6,0xb500|mask);h(start+8,0xbd00|mask);h(target,0x2700|0x60+i);h(target+2,0xe7fe);
    }
    fs.writeFileSync(`${dir}/slot-${i}.gba`,b);
}
JS
for n in 0 1 2 3;do
    node "$root/tools/recompiler.js" "$d/slot-$n.gba" 24 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/PcLocalSlotProbe.java"
    rm "$d/slot-$n.gba"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.PcLocalSlotProbe "$n"
done
