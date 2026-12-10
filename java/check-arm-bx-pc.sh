#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
node - "$d" <<'NODE'
const [,,dir]=process.argv,fs=require("node:fs");
const rom=Buffer.alloc(0x400);
rom.writeUInt32LE(0xea00007e,0);
rom[0xb2]=0x96;
[0x112fff1f,0xe3a07001,0xe3a08002,0xeafffffe].forEach((w,i)=>rom.writeUInt32LE(w,0x200+4*i));
fs.writeFileSync(dir+"/entry.gba",rom);
NODE
node "$root/tools/recompiler.js" "$d/entry.gba" 32 --java-dir "$d/emitted" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/audit.json"
rm "$d/entry.gba"
cat >"$d/ArmBxPc.java" <<'JAVA'
package com.gba2apk.game;
public final class ArmBxPc {
    public static void main(String[] args){
        for(boolean taken:new boolean[]{true,false}){
            Game g=new Game(new byte[0]);g.R[15]=Program.ENTRY;
            if(!taken)g.CPSR|=0x40000000;
            int flags=g.CPSR;
            for(int i=0;i<5&&g.R[8]!=2;i++)
                if(Program.run(g,g.R[15])==0)throw new AssertionError("missing target "+Integer.toHexString(g.R[15]));
            if(g.R[7]!=(taken?0:1)||g.R[8]!=2||g.CPSR!=flags)
                throw new AssertionError("BX PC must retain ARM and flags and only skip when NE");
        }
        System.out.println("PASS both predicates execute equivalent ARM Java from empty input");
    }
}
JAVA
"${compiler[@]}" -d "$d/c" "$d/emitted/"*.java "$root"/java/src/com/gba2apk/game/*.java "$d/ArmBxPc.java"
"${j}java" -cp "$d/c" com.gba2apk.game.ArmBxPc
node - "$d/audit.json" <<'NODE'
const r=require(process.argv[2]);
if(r.coverage.indirectTransfers.predicatedArm.emittedSites!==0)
    throw Error("known ARM PC transfer marked unresolved");
NODE
