#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2];
for(let i=0;i<6;i++){
    const b=Buffer.alloc(0x400),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const entry=i>=4?0x140:0x100+i*0x30,t=0x1a0+(i&1)*0x24;
    w(0,0xea000000|(entry-8)/4);b[0xb2]=0x96;
    if(i<2){
        const reg=i+2,base=9+i,storeList=1|(1<<reg);
        w(entry,0xe28f0000|(reg<<12)|(t-entry-8));
        w(entry+4,(i?0xe8a00000:0xe9200000)|(base<<16)|storeList);
        w(entry+8,(i?0xe9300000:0xe8b00000)|(base<<16)|0x8001);
        w(t,0xe3a07000|0x60+i);w(t+4,0xeafffffe);
    }else if(i>=4){
        const reg=3,base=11,alias=i===4?reg:4;
        w(entry,0xe28f0000|(reg<<12)|(t-entry-8));
        w(entry+4,0xe5000000|(base<<16)|(reg<<12)|(i===4?0:64));
        w(entry+8,0xe1a00000|(alias<<12)|base);
        w(entry+12,(i===4?0xe8b00000:0xe9300000)|(alias<<16));
        w(t,0xe3a07000|0x60+i);w(t+4,0xeafffffe);
    }else{
        const reg=2+i-2,base=4+i-2,alias=i===2?reg:1,start=entry+20;
        w(entry,0xe59f0000);w(entry+4,0xe12fff10);w(entry+8,0x08000000+start+1);
        h(start,0xa000|(reg<<8)|((t-((start+4)&~3))/4));h(start+2,i===2?0x1c00|(reg<<3)|reg:0x3001|(reg<<8));
        h(start+4,0x6000|(base<<3)|reg);h(start+6,0x1c00|(base<<3)|alias);
        h(start+8,0xc800|(alias<<8));h(t,0x2700|0x60+i);h(t+2,0xe7fe);
    }
    fs.writeFileSync(`${dir}/multi-${i}.gba`,b);
}
JS
for n in 0 1 2 3 4 5;do
    node "$root/tools/recompiler.js" "$d/multi-$n.gba" 24 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/PcMultiSlotProbe.java"
    rm "$d/multi-$n.gba"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.PcMultiSlotProbe "$n"
done
