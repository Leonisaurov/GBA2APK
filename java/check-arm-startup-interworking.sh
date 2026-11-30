#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
for mode in 0 1; do
  node - "$d/input-$mode.gba" "$mode" <<'NODE'
const fs=require("node:fs"),b=Buffer.alloc(0x900),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
const mode=Number(process.argv[3]),entry=0x200+mode*0x20,pool=entry+0x20,target=0x800-mode*0x20,r=mode?7:1;
w(0,0xea000000|((entry-8)/4));b[0xb2]=0x96;
w(entry,0xe59f0000|(r<<12)|(pool-entry-8));w(entry+4,mode?0xe28fe000:0xe1a0e00f);
w(entry+8,0xe12fff10|r);w(entry+12,0xeafffffe);w(pool,0x08000000+target+1);
h(target,0x277c+mode);h(target+2,0x4770);
for(let p=0x300;p<0x400;p+=4)w(p,0x08000400+p*2-0x600);
fs.writeFileSync(process.argv[2],b);
NODE
  node "$root/tools/recompiler.js" "$d/input-$mode.gba" 6 --java-dir "$d/generated-$mode" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$mode.json"
  node - "$d/$mode.json" <<'NODE'
const assert=require("node:assert/strict"),r=require(process.argv[2]);
assert.equal(r.findings.missingStaticEdges,0);
assert.equal(r.findings.unresolvedIndirect,0);
assert.equal(r.reachableEmittedBlocks,3);
NODE
  cat > "$d/Probe.java" <<'JAVA'
package com.gba2apk.game;
final class Probe{
    public static void main(String[] args){
        int mode=Integer.parseInt(args[0]);Game g=new Game(new byte[0]);g.stepFrame(700000);
        if(g.R[7]!=0x7c+mode||g.pc()!=0x0800020c+32*mode||(g.CPSR&32)!=0)
            throw new AssertionError("enlace interworking ARM→Thumb→ARM");
    }
}
JAVA
  "${j}javac" --release 8 -d "$d/classes-$mode" "$d"/generated-"$mode"/*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$d/Probe.java"
  "${j}java" -cp "$d/classes-$mode" com.gba2apk.game.Probe "$mode"
done
echo 'PASS two ARMv4T literal interworking calls use verified static successors with an empty profile'
