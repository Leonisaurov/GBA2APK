#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/arm.gba" <<'NODE'
const fs=require("node:fs"),rom=Buffer.alloc(0x1000),w=(a,v)=>rom.writeUInt32LE(v>>>0,a);
const branch=(from,to,cond,link)=>w(from,(cond<<28)|0x0a000000|(link?0x01000000:0)|(((to-from-8)>>2)&0xffffff));
branch(0,0x200,14,false);rom[0xb2]=0x96;
w(0x200,0xe3a00001);w(0x204,0xe3500001);
branch(0x208,0x300,0,true); // BLEQ: taken, must resume at +4.
w(0x20c,0xe2866004);w(0x210,0xe3500001);
branch(0x214,0x300,1,true); // BLNE: not taken, LR remains 0x0800020c.
w(0x218,0xe2866008);branch(0x21c,0xd00,15,true); // NV: no edge.
branch(0x220,0x220,14,false);
w(0x300,0xe2866002);w(0x304,0xe12fff1e);
w(0xd00,0x7fffffff);branch(0xd04,0xfd0,14,false);
fs.writeFileSync(process.argv[2],rom);
NODE
node "$root/tools/recompiler.js" "$d/arm.gba" 120 --java-dir "$d/gen"     --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/report.json"
node - "$d/report.json" <<'NODE'
const assert=require("node:assert/strict"),r=require(process.argv[2]);
assert.equal(r.findings.missingStaticEdges,0);
assert.equal(r.findings.unresolvedIndirect,0);
assert.equal(r.findings.unloweredSites,0);
assert.equal(r.reachableEmittedBlocks,5);
NODE
cat > "$d/Probe.java" <<'JAVA'
package com.gba2apk.game;
final class Probe{
    public static void main(String[] unused){
        Game g=new Game(new byte[0]);g.stepFrame(700000);
        if(g.R[6]!=14||g.R[14]!=0x0800020c||g.pc()!=0x08000220)
            throw new AssertionError("ruta de BL condicional incorrecta");
    }
}
JAVA
"${j}javac" --release 8 -d "$d/classes" "$d"/gen/*.java     "$root"/java/src/com/gba2apk/game/*.java "$d/Probe.java"
rm "$d/arm.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.Probe
echo 'PASS BL ARM predicado: tomado, no tomado y predicado NV sin destino'
