#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
if [[ ${1-} == --fixtures ]]; then
    [[ $# == 2 && -d $2 ]] || exit 2
    d=$2
else
    [[ $# == 0 ]] || exit 2
    d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
fi
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" "$root" <<'JS'
const fs=require("node:fs"),assert=require("node:assert/strict"),dir=process.argv[2],ROM=0x08000000;
const proof=require(process.argv[3]+"/tools/crt-resource-audit");
for(let i=0;i<4;i++){
    const b=Buffer.alloc(0x800),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const t=0x160+i*32,copy=0x340+i*24,veneer=0x418+i*10,src=0x580+i*32,
        ram=(i&2?0x02000000:0x03000000)+0x120+32*i,thumb=i&1,bytes=thumb?8:12;
    const bl=(p,q)=>{const delta=q-p-4;h(p,0xf000|(delta>>12&2047));h(p+2,0xf800|(delta>>1&2047));};
    const lit=(p,r,q,v)=>{h(p,0x4800|(r<<8)|((q-((p+4)&~3))/4));w(q,v);};
    w(0,0xea00003e);b[0xb2]=0x96;
    w(0x100,0xe59f0000);w(0x104,0xe12fff10);w(0x108,ROM+t+1);
    lit(t,1,t+24,ROM+src);lit(t+2,2,t+28,ram);lit(t+4,4,t+32,ram+bytes);bl(t+6,copy);
    lit(t+10,3,t+36,ram|thumb);bl(t+12,veneer);h(t+16,0xe7fe);h(veneer,0x4718);
    [0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770]
        .forEach((v,j)=>h(copy+2*j,v));
    if(thumb){h(src,0x4f00);h(src+2,0x4770);}
    else{w(src,0xe59f7000);w(src+4,0xe12fff1e);}
    const value=i&2?0x06001234+i:0x531+i;
    w(src+bytes-4,value);
    const plans=proof.proveArmStartupBanks(b);
    assert.equal(plans.length,1);
    assert.deepEqual(plans[0].entryPoints,[ram|thumb]);
    assert.equal(plans[0].site,ROM+copy+10);
    assert.equal(plans[0].link,ROM+t+11);
    assert.deepEqual(plans[0].spans,[0,bytes-4]);
    for(const change of [
        z=>z.writeUInt16LE(0xc902,copy+10),
        z=>z.writeUInt16LE(0x4700,veneer),
        z=>z.writeUInt32LE(ram+bytes+4,t+32),
        z=>z.writeUInt32LE(0x07000400,src+bytes-4),
        z=>z.writeUInt32LE((ram+bytes)|thumb,t+36)
    ]){
        const wrong=Buffer.from(b);change(wrong);assert.equal(proof.proveArmStartupBanks(wrong).length,0);
    }
    fs.writeFileSync(`${dir}/crt-word-copy-${i}.gba`,b);
    fs.writeFileSync(`${dir}/crt-word-copy-${i}.expect`,[ram,bytes,value,ROM+src+bytes].join(" ")+"\n");
}
JS
if [[ ${1-} == --fixtures ]]; then exit 0; fi
for n in 0 1 2 3; do
    node "$root/tools/recompiler.js" "$d/crt-word-copy-$n.gba" 80 --java-dir "$d/g$n" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/CrtWordCopyProbe.java"
    rm "$d/crt-word-copy-$n.gba";read -r -a x < "$d/crt-word-copy-$n.expect"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.CrtWordCopyProbe "${x[@]}"
done
