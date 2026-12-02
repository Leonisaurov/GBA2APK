#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
node - "$d" <<'NODE'
const [,,d]=process.argv,fs=require("node:fs");
for(const mode of ["exact","bypass"]){
    const b=Buffer.alloc(0x400),w=(a,v)=>b.writeUInt32LE(v>>>0,a);
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,mode==="bypass"?0x2a000001:0xe1a00000); // BCS skips the ADR and link producer.
    w(0x204,0xe28f3075); // ADR r3 to Thumb 0x08000281.
    w(0x208,0xe1a0e00f); // LR receives ARM continuation 0x08000210.
    w(0x20c,0x112fff13); // BXNE r3.
    w(0x210,0xe3a04042);w(0x214,0xeafffffe);
    b.writeUInt16LE(0x2549,0x280);b.writeUInt16LE(0x4770,0x282);
    fs.writeFileSync(d+"/"+mode+".gba",b);
}
NODE
for mode in exact bypass;do
    node "$root/tools/recompiler.js" "$d/$mode.gba" 32 --java-dir "$d/g-$mode" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$mode.json"
    rm "$d/$mode.gba"
done
cat > "$d/Probe.java" <<'JAVA'
package com.gba2apk.game;
final class Probe {
    public static void main(String[] args){
        for(boolean taken:new boolean[]{true,false}){
            Game g=new Game(new byte[0]);g.R[15]=Program.ENTRY;
            if(!taken)g.CPSR|=0x40000000;
            int flags=g.CPSR;
            boolean sawThumb=false,sawArmContinuation=false;
            for(int i=0;i<10&&g.R[4]!=0x42;i++){
                int t=(g.CPSR&Game.CPSR_T)==0?0:1;
                int key=g.R[15]|t;
                if(key==0x08000281)sawThumb=true;
                if(key==0x08000210)sawArmContinuation=true;
                if(Program.run(g,key)==0)throw new AssertionError("missing Java key "+Integer.toHexString(key));
            }
            if(sawThumb!=taken||(taken&&!sawArmContinuation)||g.CPSR!=flags||g.R[4]!=0x42||
                g.R[5]!=(taken?0x49:0)||g.R[14]!=0x08000210)
                throw new AssertionError("wrong mode, PC, register or link after interworking");
        }
    }
}
JAVA
"${compiler[@]}" -d "$d/c" "$d/g-exact/"*.java "$root"/java/src/com/gba2apk/game/*.java "$d/Probe.java"
"${j}java" -cp "$d/c" com.gba2apk.game.Probe
node - "$d/exact.json" "$d/bypass.json" <<'NODE'
const assert=require("node:assert/strict"),exact=require(process.argv[2]),bypass=require(process.argv[3]);
const pending=r=>r.coverage.indirectTransfers.predicatedArm.examples.some(x=>x.site===0x0800020c);
assert.equal(pending(exact),false,"same-block ADR and LR dominate the transfer");
assert.equal(pending(bypass),true,"independent entry necessarily leaves origin open");
NODE
echo 'PASS predicated ARM BX calls Thumb and returns to ARM; alternate entry remains unknown'
