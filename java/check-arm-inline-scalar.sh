#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2];
for(let i=0;i<9;i++){
    const b=Buffer.alloc(0x400),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const entry=0x100+i*40,base=6+i%6,at=entry+16,first=entry+4;
    w(0,0xea000000|(entry-8)/4);b[0xb2]=0x96;
    if(i>=6){
        const mirror=i===6?0x402:i===7?0x404:0x408;
        w(entry,0xe28f0000|(base<<12)|12);
        w(entry+4,0xe2800000|(base<<16)|(base<<12)|mirror);
        w(entry+8,0xe5901004|(base<<16));w(entry+12,0xea000003);
        w(entry+20,0);w(entry+24,0x0000beef);w(entry+32,0xeafffffe);
        fs.writeFileSync(`${dir}/inline-${i}.gba`,b);continue;
    }
    w(entry,i===4?0xe1a00000:0xea000002);
    w(first,0x0e005555);w(first+4,i===5?0x12345678:0x04000130);w(first+8,0x00001f2e);
    w(at,0xe24f0000|(base<<12)|(at+8-first));
    w(at+4,0xe5901000|(base<<16));w(at+8,0xe5902004|(base<<16));w(at+12,0xe5903008|(base<<16));w(at+16,0xeafffffe);
    fs.writeFileSync(`${dir}/inline-${i}.gba`,b);
}
JS
for n in 0 1 2 3 5 6 7;do
    node "$root/tools/recompiler.js" "$d/inline-$n.gba" 48 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ArmInlineScalarProbe.java"
    rm "$d/inline-$n.gba"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.ArmInlineScalarProbe "$n"
done
node "$root/tools/recompiler.js" "$d/inline-4.gba" 48 --java-dir "$d/g4" --profile "$root/tools/profile-empty.json" --no-cartridge >"$d/rejected.log" 2>&1
grep -Fq '0 cargas literales traducidas' "$d/rejected.log"
echo 'PASS removing the skip branch does not authorize the literal island'
node "$root/tools/recompiler.js" "$d/inline-8.gba" 48 --java-dir "$d/g8" --profile "$root/tools/profile-empty.json" --no-cartridge >"$d/nonalias.log" 2>&1
grep -Fq '0 cargas literales traducidas' "$d/nonalias.log"
echo 'PASS a non-cartridge region does not authorize the scalar'
