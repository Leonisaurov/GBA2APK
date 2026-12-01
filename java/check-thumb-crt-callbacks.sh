#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
if [[ ${1-} == --fixtures ]]; then
    [[ $# == 2 && -d $2 ]] || exit 2
    d=$2
else
    [[ $# == 0 ]] || exit 2
    d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
fi
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" "$root" <<'JS'
const fs=require("node:fs"),assert=require("node:assert/strict"),dir=process.argv[2];
const cb=require(process.argv[3]+"/tools/thumb-crt-callbacks"),R=0x08000000;
for(let i=0;i<8;i++){
    const b=Buffer.alloc(0x900),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const boot=0x100+i*12,t=0x200+i*0x30,cp=0x330+i*0x18,run=i>=4?0x680+(i-4)*0x80:0x3b0+i*0x28,veneer=0x4a0+i*4,
        a=0x500+i*0x20,z=a+8,src=0x780+i*0x20,ram=(i%2?0x03000000:0x02000000)+i*64+0x200;
    const bl=(p,q)=>{const d=q-p-4;h(p,0xf000|(d>>12&2047));h(p+2,0xf800|(d>>1&2047));};
    const lit=(p,r,q,v)=>{h(p,0x4800|(r<<8)|((q-((p+4)&~3))/4));w(q,v);};
    w(0,0xea000000|(boot-8)/4);b[0xb2]=0x96;
    w(boot,0xe59f0000);w(boot+4,0xe12fff10);w(boot+8,R+t+1);
    lit(t,1,t+20,R+src);lit(t+2,2,t+24,ram);lit(t+4,4,t+28,ram+8);
    bl(t+6,cp);
    if(i>=4){lit(t+10,3,t+32,R+run);bl(t+12,veneer);h(t+16,0xe7fe);}
    else{bl(t+10,run);h(t+14,0xe7fe);}
    [0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770].forEach((v,j)=>h(cp+2*j,v));
    if(i>=4){
        const op=[0xe92d4070,0xe59f603c,0xe59f503c,0xe0466005,
            0xe1b06146,0x0a000007,0xe3a04000,0xe2455004,0xe5b53004,
            0xe2844001,0xe1a0e00f,0xe12fff13,0xe1560004,0x1afffff9,
            0xe8bd4070,0xe12fff1e];
        if(i===5)op.splice(4,0,0);
        if(i>=6){
            const first=i===6?[0xe59f303c,0xe59f503c,0xe1530005,0xe0436005,0x0a000008,0xe3a04000,0xe1a06146]:
                [0xe59f503c,0xe59f303c,0xe0436005,0xe1530005,0xe1a06146,0x0a000007,0xe3a04000];
            op.splice(1,6,...first);
            op[14]=0x8afffff9;
        }
        op.forEach((v,j)=>w(run+j*4,v));
        if(i===5){
            const helper=0x464;
            w(run+16,0xeb000000|((helper-run-24)/4&0xffffff));
            [0xe1a0c00d,0xe92ddff8,0xe24cb004,0xe24bd028,0xe89d6ff0,0xe12fff1e]
                .forEach((v,j)=>w(helper+4*j,v));
        }
        w(run+72,i===7?ram:ram+8);w(run+76,i===7?ram+8:ram);
    }else{
        h(run,0xb500);lit(run+2,5,run+28,ram);lit(run+4,6,run+32,ram+8);
        [0x1b76,0x10b6,0xd006,0x2400,0xcd08,0x3401].forEach((v,j)=>h(run+6+2*j,v));
        bl(run+18,veneer);h(run+22,0x42a6);h(run+24,0xd1f9);h(run+26,0xbd00);
    }
    h(veneer,0x4718);h(a,0x3703+i);h(a+2,0x4770);
    w(z,0xe2877000|6+i);w(z+4,0xe12fff1e);
    w(src,i&2?R+z:R+a+1);w(src+4,i&2?R+a+1:R+z);
    assert.equal(cb.collect(b).get(R+cp+10).length,1);
    for(const [off,val,width] of [[src+4,0x06000000,4],[i<4?veneer:run+20+(i===5?4:i>=6?8:0),0x4700,2],[cp+10,0xc902,2]]){
        const wrong=Buffer.from(b);
        if(width===4)wrong.writeUInt32LE(val,off);else wrong.writeUInt16LE(val,off);
        assert.equal(cb.collect(wrong).size,0);
    }
    fs.writeFileSync(`${dir}/crt-callbacks-${i}.gba`,b);
    fs.writeFileSync(`${dir}/crt-callbacks-${i}.expect`,[ram,9+2*i,b.readUInt32LE(src),b.readUInt32LE(src+4)].join(" ")+"\n");
}
JS
if [[ ${1-} == --fixtures ]]; then exit 0; fi
for n in 0 1 2 3 4 5 6 7;do
    node "$root/tools/recompiler.js" "$d/crt-callbacks-$n.gba" 80 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbCrtCallbackProbe.java"
    rm "$d/crt-callbacks-$n.gba";read -r -a x < "$d/crt-callbacks-$n.expect"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.ThumbCrtCallbackProbe "${x[@]}"
done
