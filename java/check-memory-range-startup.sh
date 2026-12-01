#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" "$root" <<'NODE'
const fs=require("node:fs"),api=require(process.argv[3]+"/tools/crt-resource-audit");
const assert=require("node:assert/strict"),ROM=0x08000000;
for(let id=0;id<2;id++){
    const b=Buffer.alloc(0xa00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const f=0x200+32*id,pool=f+32,src=0x460+0x80*id,dst=0x02000400+id*0x1000,leaf=0x630+id*0x60;
    w(0,0xea000000|((f-8)/4));b[0xb2]=0x96;
    [ROM+src,dst,id?0x04000011:34].forEach((v,i)=>{
        const p=f+4*i,q=pool+4*i;
        w(p,0xe59f0000|(i<<12)|(q-p-8));w(q,v);
    });
    const stage=f+96,bank=0x820+id*0xc0,arm=0x03001800+id*0x200,veneer=0x740+id*0x28,handler=0x780+id*0x30;
    w(f+12,0xef0b0000);w(f+16,0xe59f0014);w(f+20,0xe12fff10);w(f+44,ROM+stage);
    [ROM+bank,arm,id?0x04000010:32].forEach((v,i)=>{
        const p=stage+4*i,q=stage+48+4*i;
        w(p,0xe59f0000|(i<<12)|(q-p-8));w(q,v);
    });
    w(stage+12,0xef0b0000);w(stage+16,0xe59f0024);w(stage+20,0xe1a0e00f);w(stage+24,0xe12fff10);
    w(stage+60,arm);
    w(stage+28,0xe59f001c);w(stage+32,0xe1a0e00f);w(stage+36,0xe12fff10);w(stage+40,0xeafffffe);w(stage+64,arm+41);
    w(veneer,0x46c04778);w(veneer+4,0xe51ff004);w(veneer+8,arm);
    w(veneer+24,0xe7fd4778);w(veneer+28,0xe59fc000);w(veneer+32,0xe12fff1c);w(veneer+36,arm+41);
    w(bank,0xe59f1018);w(bank+4,0xe92d4004);w(bank+8,0xe1a0e00f);w(bank+12,0xe12fff11);
    w(bank+16,0xe8bd4004);w(bank+20,0xe2877001);w(bank+24,0xe12fff1e);w(bank+32,ROM+handler+1);
    [0xb510,0x2768+id,0xbc10,0xbc02,0x4708].forEach((v,i)=>h(bank+40+2*i,v));
    h(handler,0x275b);h(handler+2,0x4770);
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
    const bankPlans=api.proveArmStartupBanks(b,plan);
    assert.equal(bankPlans.length,1);assert.deepEqual(bankPlans[0].entryPoints,[arm,arm+41]);
    assert.deepEqual(bankPlans[0].externalTargets,[ROM+handler+1]);
    const wrongPath=Buffer.from(b);
    wrongPath.writeUInt32LE(0x46c04778,veneer+12);wrongPath.writeUInt32LE(0xe51ff004,veneer+16);
    wrongPath.writeUInt32LE(arm+4,veneer+20);
    assert.equal(api.proveArmStartupBanks(wrongPath,plan).length,0);
    for(const edit of [
        x=>x.writeUInt32LE(1,src+4),x=>x.writeUInt32LE(ROM+leaf+5,src+36),
        x=>x.writeUInt32LE(0x07000000,leaf+4),x=>x.writeUInt32LE(0x05000000,pool+4),
        x=>x.writeUInt32LE(0xef0c0000,f+12),x=>x.writeUInt32LE(0x01000011,pool+8)
    ]){const bad=Buffer.from(b);edit(bad);assert.equal(api.initializeRanges(bad).length,0);}
    fs.writeFileSync(process.argv[2]+"/range-"+id+".gba",b);
    fs.writeFileSync(process.argv[2]+"/range-"+id+".txt",[dst,ROM+leaf+1,arm].join(" ")+"\n");
}
NODE
for id in 0 1; do
    node "$root/tools/recompiler.js" "$d/range-$id.gba" 200 --java-dir "$d/gen-$id" \
       --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/audit-$id.json"
    cat >"$d/Probe.java" <<'JAVA'
package com.gba2apk.game;
final class Probe{
    public static void main(String[] args){
        int base=Integer.parseInt(args[0]),first=Integer.parseInt(args[1]),arm=Integer.parseInt(args[2]);
        Game g=new Game(new byte[0]);g.ww(base-4,0x12345678);g.ww(base+68,0x87654321);
        g.stepFrame(700000);
        if(g.R[7]!=0x68+((arm-0x03001800)>>9)||g.rw(base-4)!=0x12345678||g.rw(base+68)!=0x87654321)
            throw new AssertionError("no completó o escribió fuera de la estructura");
        for(int i=0;i<3;i++)
            if(g.rw(base+12*i)!=0||g.rw(base+12*i+4)!=0||g.rw(base+12*i+8)!=i)
                throw new AssertionError("descriptor inicial incorrecto");
        for(int i=0;i<2;i++){
            int q=base+36+16*i;
            if(g.rw(q)!=first+16*i||g.rw(q+4)!=first+16*i+8||g.rw(q+8)!=0||g.rw(q+12)!=0)
                throw new AssertionError("par de proveedores incorrecto");
        }
        g.requireStartupCode(arm,28);
        g.requireStartupCode(arm+40,10);
        try{g.rw(arm);throw new AssertionError("código trasladado expuesto como datos");}
        catch(IllegalStateException expected){
            if(!expected.getMessage().contains("IWRAM"))throw expected;
        }
    }
}
JAVA
    "${j}javac" --release 8 -d "$d/classes-$id" "$d"/gen-"$id"/*.java "$root"/java/src/com/gba2apk/game/*.java "$d/Probe.java"
    read -r base first arm < "$d/range-$id.txt"
    "${j}java" -cp "$d/classes-$id" com.gba2apk.game.Probe "$base" "$first" "$arm"
done
echo "PASS ARM CpuSet startup: typed EWRAM tables, IWRAM code, closed interworking and guards"
