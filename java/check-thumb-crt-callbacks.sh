#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" "$root" <<'JS'
const fs=require("node:fs"),assert=require("node:assert/strict"),dir=process.argv[2];
const cb=require(process.argv[3]+"/tools/thumb-crt-callbacks"),R=0x08000000;
for(let i=0;i<4;i++){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const boot=0x100+i*12,t=0x200+i*0x30,cp=0x330+i*0x18,run=0x3b0+i*0x28,veneer=0x4a0+i*4,
        a=0x500+i*0x20,z=a+8,src=0x780+i*0x20,ram=(i%2?0x03000000:0x02000000)+i*64+0x200;
    const bl=(p,q)=>{const d=q-p-4;h(p,0xf000|(d>>12&2047));h(p+2,0xf800|(d>>1&2047));};
    const lit=(p,r,q,v)=>{h(p,0x4800|(r<<8)|((q-((p+4)&~3))/4));w(q,v);};
    w(0,0xea000000|(boot-8)/4);b[0xb2]=0x96;
    w(boot,0xe59f0000);w(boot+4,0xe12fff10);w(boot+8,R+t+1);
    lit(t,1,t+20,R+src);lit(t+2,2,t+24,ram);lit(t+4,4,t+28,ram+8);
    bl(t+6,cp);bl(t+10,run);h(t+14,0xe7fe);
    [0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770].forEach((v,j)=>h(cp+2*j,v));
    h(run,0xb500);lit(run+2,5,run+28,ram);lit(run+4,6,run+32,ram+8);
    [0x1b76,0x10b6,0xd006,0x2400,0xcd08,0x3401].forEach((v,j)=>h(run+6+2*j,v));
    bl(run+18,veneer);h(run+22,0x42a6);h(run+24,0xd1f9);h(run+26,0xbd00);
    h(veneer,0x4718);h(a,0x3703+i);h(a+2,0x4770);
    w(z,0xe2877000|6+i);w(z+4,0xe12fff1e);
    w(src,i&2?R+z:R+a+1);w(src+4,i&2?R+a+1:R+z);
    assert.equal(cb.collect(b).get(R+cp+10).length,1);
    for(const [off,val,width] of [[src+4,0x06000000,4],[veneer,0x4700,2],[cp+10,0xc902,2]]){
        const wrong=Buffer.from(b);
        if(width===4)wrong.writeUInt32LE(val,off);else wrong.writeUInt16LE(val,off);
        assert.equal(cb.collect(wrong).size,0);
    }
    fs.writeFileSync(`${dir}/callbacks-${i}.gba`,b);
    fs.writeFileSync(`${dir}/callbacks-${i}.expect`,[ram,9+2*i,b.readUInt32LE(src),b.readUInt32LE(src+4)].join(" ")+"\n");
}
JS
for n in 0 1 2 3;do
    node "$root/tools/recompiler.js" "$d/callbacks-$n.gba" 80 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbCrtCallbackProbe.java"
    rm "$d/callbacks-$n.gba";read -r -a x < "$d/callbacks-$n.expect"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.ThumbCrtCallbackProbe "${x[@]}"
done
