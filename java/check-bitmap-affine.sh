#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),d=process.argv[2];
const cases=[
    [3,0,256,0,0,256,0,0],
    [3,0,256,0,0,0,0,0],
    [3,0,0,-256,256,0,181*256,0],
    [4,1,-256,0,0,256,219*256,-3*256],
    [5,0,256,0,0,256,-13*256,0],
    [5,1,128,32,-64,192,-205,20*256]
];
for(const [i,[mode,page,pa,pb,pc,pd,ox,oy]] of cases.entries()){
    const b=Buffer.alloc(0x380),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const e=0x140+12*i,lit=e+0x70;
    w(0,0xea000000|(e-8)/4);b[0xb2]=0x96;
    w(e,0xe3a01301); // r1=0x04000000
    const set=(i,offset,value)=>{
        const p=e+4+i*8,l=lit+i*4;
        w(p,0xe59f0000|l-p-8);w(p+4,0xe5810000|offset);w(l,value);
    };
    set(0,0,0x400|mode|(page?16:0));
    set(1,12,0x2000); // Overflow flag does not wrap bitmap samples.
    set(2,0x20,(pb<<16)|(pa&65535));set(3,0x24,(pd<<16)|(pc&65535));
    set(4,0x28,ox&0x0fffffff);set(5,0x2c,oy&0x0fffffff);
    set(6,0x50,mode===4?0x00000084:0); // Brighten only BG2, not backdrop.
    set(7,0x54,mode===4?8:0);w(e+68,0xeafffffe);
    fs.writeFileSync(`${d}/bitmap-${i}.gba`,b);
    fs.writeFileSync(`${d}/bitmap-${i}.expect`,cases[i].join(" ")+"\n");
}
JS
for n in 0 1 2 3 4 5;do
    node "$root/tools/recompiler.js" "$d/bitmap-$n.gba" 64 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BitmapAffineProbe.java"
    rm "$d/bitmap-$n.gba";read -r -a x < "$d/bitmap-$n.expect"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.BitmapAffineProbe "${x[@]}"
done
