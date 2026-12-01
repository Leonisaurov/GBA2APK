#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2],rom=Buffer.alloc(0x1002),seeds=[],rows=[],base=0x08000000,
    w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
w(0,0xea00007e);rom[0xb2]=0x96;w(0x200,0xeafffffe);
function record(slot,phase,delta,lane,size,source,rd,rn){
    const pc=slot+2*phase,pool=slot+16,ptr=base+source+lane-delta;
    h(pc,0x4800|(rn<<8)|((pool-((pc+4)&~3))/4));w(pool,ptr);
    h(pc+2,(size===4?0x6800:size===2?0x8800:0x7800)|((delta/size)<<6)|(rn<<3)|rd);
    h(pc+4,0xe7fe);
    seeds.push((base+pc)|1,(base+pc+2)|1);
    const offset=source+lane,address=offset&~(size-1),
        bytes=[...rom.subarray(address,address+size)],shift=offset-address;
    if(bytes.length!==size)throw Error("incomplete fixture data");
    let value=0;
    bytes.forEach((v,i)=>{value+=v*256**((i-shift+4)%4);});
    rows.push([base+pc,rn,rd,ptr,delta,size,value>>>0].join(" "));
}
let n=0;
for(const size of [4,2,1])for(let lane=0;lane<4;lane++)for(let phase=0;phase<2;phase++){
    const source=0x800+8*n;
    w(source,0xa7839103+n*0x01030205);
    w(source+4,0x4961ebce);
    const rn=[1,4,7][n%3],rd=n%3===1?rn:(rn+1)%8;
    record(0x300+24*n++,phase,size*(phase?31:1),lane,size,source,rd,rn);
}
w(0xffc,0x90753aa3);rom.writeUInt16LE(0xeaf4,0x1000);
record(0x600,0,0,3,4,0xffc,3,4); // last complete word, last byte lane
record(0x620,1,0,1,2,0x1000,4,3); // last complete halfword, odd lane
const denied=0x660;
h(denied,0x4a01);h(denied+2,0x6811);h(denied+4,0xe7fe);w(denied+8,base+0x1001);
seeds.push((base+denied)|1);
fs.writeFileSync(dir+"/cases",rows.join("\n")+"\n");
fs.writeFileSync(dir+"/denied",String((base+denied)|1));
fs.writeFileSync(dir+"/fixture.gba",rom);
fs.writeFileSync(dir+"/profile.json",JSON.stringify({seeds,relocations:[]}));
JS
for variant in attached detached;do
    opts=(); if [[ $variant == detached ]]; then opts+=(--no-cartridge); fi
    node "$root/tools/recompiler.js" "$d/fixture.gba" 200 --java-dir "$d/$variant" --profile "$d/profile.json" "${opts[@]}"
    "${j}javac" --release 8 -d "$d/$variant-classes" "$d/$variant/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbGuardedLiteralProbe.java"
done
"${j}java" -cp "$d/attached-classes" com.gba2apk.game.ThumbGuardedLiteralProbe "$d/cases" "$d/denied" "$d/fixture.gba"
rm "$d/fixture.gba"
"${j}java" -cp "$d/detached-classes" com.gba2apk.game.ThumbGuardedLiteralProbe "$d/cases" "$d/denied"
