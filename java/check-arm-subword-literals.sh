#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2],rom=Buffer.alloc(0x1601),base=0x08000000,
    seeds=[],rows=[],w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
w(0,0xea00007e);rom[0xb2]=0x96;w(0x200,0xeafffffe);
function load(kind,cond,rd,pc,source){
    const delta=source-(pc+8),n=Math.abs(delta),up=delta>=0?0x800000:0;
    if(kind==="b")return (cond<<28)|0x055f0000|up|(rd<<12)|n;
    const sh={h:0xb0,sb:0xd0,sh:0xf0}[kind];
    if(n>255)throw Error("fixture halfword offset");
    return (cond<<28)|0x015f0000|up|(rd<<12)|((n&0xf0)<<4)|sh|(n&15);
}
function add(kind,cond,rd,pc,target,expected){
    w(pc,load(kind,cond,rd,pc,target));w(pc+4,0xe3a06033);w(pc+8,0xeafffffe);
    seeds.push(base+pc);rows.push([base+pc,rd,cond,expected>>>0,0].join(" "));
}
let index=0;
for(const kind of ["b","h","sb","sh"])for(let above=0;above<2;above++)
for(let lane=0;lane<4;lane++)for(const cond of [14,0,1,15]){
    const slot=0x300+24*index,pc=slot+8,source=slot+(above?20:0);
    const bytes=(index&1)?[0x82,0x74,0x56,0xa7]:[0x19,0x83,0xd1,0x62];
    bytes.forEach((v,i)=>{rom[source+i]=v;});
    const unsigned=bytes[lane],half=bytes[lane&~1]+256*bytes[(lane&~1)+1];
    const signed=(v,bits)=>v>=2**(bits-1)?v-2**bits:v;
    const result=kind==="b"?unsigned:kind==="sb"?signed(unsigned,8):
        kind==="sh"?lane&1?signed(unsigned,8):signed(half,16):
        lane&1?((half%256)*2**24+Math.floor(half/256)):half;
    add(kind,cond,[0,3,9,12][(index++)%4],pc,source+lane,result);
}
// The very last byte is sufficient for either byte form, but not for LDRH.
rom[0x1600]=0x91;
add("b",14,5,0x14f0,0x1600,0x91);
add("sb",14,8,0x1508,0x1600,-111);
const failure=0x1530;
w(failure,load("h",14,9,failure,0x1600));w(failure+4,0xeafffffe);seeds.push(base+failure);
fs.writeFileSync(dir+"/cases",rows.join("\n")+"\n");
fs.writeFileSync(dir+"/denied",String(base+failure));
fs.writeFileSync(dir+"/fixture.gba",rom);
fs.writeFileSync(dir+"/profile.json",JSON.stringify({seeds,relocations:[]}));
JS
for variant in attached detached;do
    opts=(); if [[ $variant == detached ]]; then opts+=(--no-cartridge); fi
    node "$root/tools/recompiler.js" "$d/fixture.gba" 350 --java-dir "$d/$variant" --profile "$d/profile.json" "${opts[@]}"
    "${j}javac" --release 8 -d "$d/$variant-classes" "$d/$variant/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ArmRotatedLiteralProbe.java"
done
"${j}java" -cp "$d/attached-classes" com.gba2apk.game.ArmRotatedLiteralProbe "$d/cases" "$d/denied" "$d/fixture.gba"
rm "$d/fixture.gba"
"${j}java" -cp "$d/detached-classes" com.gba2apk.game.ArmRotatedLiteralProbe "$d/cases" "$d/denied"
