#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2];
for(const [i,[entry,op,target]] of [[0x260,0xe28fff80,0x468],[0x370,0xe24ff080,0x2f8],
    [0x180,0x028ff020,0x1a8],[0x220,0xe25ff004,0x224],[0x210,0xe29ff012,0x22a]].entries()){
    const b=Buffer.alloc(0x500),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    w(0,0xea000000|(entry-8)/4);b[0xb2]=0x96;w(entry,op);
    if(i===2){w(entry+4,0xe3a07036);w(entry+8,0xeafffffe);}
    if(i===4){h(target,0x2777);h(target+2,0xe7fe);}
    else {w(target,0xe3a07000|0x60+i);w(target+4,0xeafffffe);}
    fs.writeFileSync(`${dir}/branch-${i}.gba`,b);
}
JS
for n in 0 1 2 3 4;do
    node "$root/tools/recompiler.js" "$d/branch-$n.gba" 24 --java-dir "$d/g$n" --profile "$root/tools/profile-empty.json" --no-cartridge
    "${j}javac" --release 8 -d "$d/c$n" "$d/g$n/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ArmPcImmediateProbe.java"
    rm "$d/branch-$n.gba"
    "${j}java" -cp "$d/c$n" com.gba2apk.game.ArmPcImmediateProbe "$n"
done
