#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2],rom=Buffer.alloc(0x1406),seeds=[],targets=[],rows=[];
const base=0x08000000,w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
w(0,0xea00007e);rom[0xb2]=0x96;w(0x200,0xeafffffe);
const rot=(word,n)=>((word<<n)|(word>>>(32-n)))>>>0;
function fixture(n,literal,rd,cond,value,target=0){
    const site=0x500+n*12,delta=literal-(site+8);
    w(site,(cond<<28)|0x051f0000|((delta>=0?1:0)<<23)|(rd<<12)|Math.abs(delta));
    w(site+4,0xe3a06033);w(site+8,0xeafffffe);
    seeds.push(base+site);rows.push([base+site,rd,cond,value>>>0,target].join(" "));
}
let n=0;
for(const pc of [false,true])for(let dir=0;dir<2;dir++)
for(let lane=0;lane<4;lane++)for(const cond of [14,0,1,15]){
    const pool=(dir?0xa00:0x240)+n*8;
    const target=pc?base+0x1000+n*8:0,rd=pc?15:[0,3,12][n%3],loaded=pc?target|3:0xa173c241+(n*0x01498807);
    w(pool,rot(loaded,lane*8));w(pool+4,0x99558321);
    if(pc){const p=target-base;w(p,0xe3a07047);w(p+4,0xeafffffe);targets.push(target);}
    fixture(n++,pool+lane,rd,cond,loaded,target);
}
w(0x1400,0xd34f8701); // last complete physical word
rom.writeUInt16LE(0xa6b5,0x1404); // incomplete following word
fixture(n++,0x1403,11,14,0x4f8701d3);
const denied=0x1320,delta=0x1405-(denied+8);
w(denied,0xe59f9000|delta);w(denied+4,0xeafffffe);seeds.push(base+denied);
fs.writeFileSync(dir+"/cases",rows.join("\n")+"\n");
fs.writeFileSync(dir+"/denied",String(base+denied));
fs.writeFileSync(dir+"/fixture.gba",rom);
for(const variant of ["detached","attached"])
    fs.writeFileSync(dir+"/"+variant+".json",JSON.stringify({seeds:seeds.concat(variant==="attached"?targets:[]),relocations:[]}));
JS
for variant in attached detached;do
    opts=(); if [[ $variant == detached ]]; then opts+=(--no-cartridge); fi
    node "$root/tools/recompiler.js" "$d/fixture.gba" 450 --java-dir "$d/$variant" --profile "$d/$variant.json" "${opts[@]}"
    "${j}javac" --release 8 -d "$d/$variant-classes" "$d/$variant/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ArmRotatedLiteralProbe.java"
done
"${j}java" -cp "$d/attached-classes" com.gba2apk.game.ArmRotatedLiteralProbe "$d/cases" "$d/denied" "$d/fixture.gba"
rm "$d/fixture.gba"
"${j}java" -cp "$d/detached-classes" com.gba2apk.game.ArmRotatedLiteralProbe "$d/cases" "$d/denied"
