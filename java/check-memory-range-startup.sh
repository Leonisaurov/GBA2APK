#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" "$root" <<'NODE'
const fs=require("node:fs"),api=require(process.argv[3]+"/tools/crt-resource-audit");
const assert=require("node:assert/strict"),ROM=0x08000000;
for(let id=0;id<2;id++){
    const b=Buffer.alloc(0x800),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const f=0x200+32*id,pool=f+32,src=0x460+0x80*id,dst=0x02000400+id*0x1000,leaf=0x630+id*0x60;
    w(0,0xea000000|((f-8)/4));b[0xb2]=0x96;
    [ROM+src,dst,id?0x04000011:34].forEach((v,i)=>{
        const p=f+4*i,q=pool+4*i;
        w(p,0xe59f0000|(i<<12)|(q-p-8));w(q,v);
    });
    w(f+12,0xef0b0000);w(f+16,0xe3a0705c);w(f+20,0xeafffffe);
    for(let i=0;i<3;i++)w(src+i*12+8,i);
    [0x02001000,0x02040000,0x03002000,0x03006000].forEach((v,i)=>{
        const fn=leaf+8*i;
        if(i===1&&id){
            h(fn,0x2081);h(fn+2,0x0480);h(fn+4,0x4770);
        }else{h(fn,0x4800);h(fn+2,0x4770);w(fn+4,v);}
        w(src+36+16*(i>>1)+4*(i&1),ROM+fn+1);
    });
    const plan=api.initializeRanges(b);
    assert.equal(plan.length,1);assert.equal(plan[0].n,3);assert.equal(plan[0].records.length,2);
    for(const edit of [
        x=>x.writeUInt32LE(1,src+4),x=>x.writeUInt32LE(ROM+leaf+5,src+36),
        x=>x.writeUInt32LE(0x07000000,leaf+4),x=>x.writeUInt32LE(0x05000000,pool+4),
        x=>x.writeUInt32LE(0xef0c0000,f+12),x=>x.writeUInt32LE(0x01000011,pool+8)
    ]){const bad=Buffer.from(b);edit(bad);assert.equal(api.initializeRanges(bad).length,0);}
    fs.writeFileSync(process.argv[2]+"/range-"+id+".gba",b);
    fs.writeFileSync(process.argv[2]+"/range-"+id+".txt",[dst,ROM+leaf+1].join(" ")+"\n");
}
NODE
for id in 0 1; do
    node "$root/tools/recompiler.js" "$d/range-$id.gba" 200 --java-dir "$d/gen-$id" \
       --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/audit-$id.json"
    cat >"$d/Probe.java" <<'JAVA'
package com.gba2apk.game;
final class Probe{
    public static void main(String[] args){
        int base=Integer.parseInt(args[0]),first=Integer.parseInt(args[1]);
        Game g=new Game(new byte[0]);g.ww(base-4,0x12345678);g.ww(base+68,0x87654321);
        g.stepFrame(700000);
        if(g.R[7]!=0x5c||g.rw(base-4)!=0x12345678||g.rw(base+68)!=0x87654321)
            throw new AssertionError("no completó o escribió fuera de la estructura");
        for(int i=0;i<3;i++)
            if(g.rw(base+12*i)!=0||g.rw(base+12*i+4)!=0||g.rw(base+12*i+8)!=i)
                throw new AssertionError("descriptor inicial incorrecto");
        for(int i=0;i<2;i++){
            int q=base+36+16*i;
            if(g.rw(q)!=first+16*i||g.rw(q+4)!=first+16*i+8||g.rw(q+8)!=0||g.rw(q+12)!=0)
                throw new AssertionError("par de proveedores incorrecto");
        }
    }
}
JAVA
    "${j}javac" --release 8 -d "$d/classes-$id" "$d"/gen-"$id"/*.java "$root"/java/src/com/gba2apk/game/*.java "$d/Probe.java"
    read -r base first < "$d/range-$id.txt"
    "${j}java" -cp "$d/classes-$id" com.gba2apk.game.Probe "$base" "$first"
done
echo "PASS two ARM CpuSet memory-table layouts translated to initialized EWRAM without ROM"
