#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d" <<'JS'
const fs=require("node:fs"),dir=process.argv[2],rom=Buffer.alloc(0x1500),seeds=[];
rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;
rom.writeUInt32LE(0xeafffffe,0x200);
const opcodes=[
    0x00902001, // ADDS r2,r0,r1
    0x00020193, // MUL r2,r3,r1
    0x05841004, // STR r1,[r4,#4]
    0x04942004, // LDR r2,[r4],#4
    0x01d420f3, // LDRSH r2,[r4,#3]
    0x01042091, // SWP r2,r1,[r4]
    0x08a40003, // STMIA r4!,{r0,r1}
    0x08b4000c, // LDMIA r4!,{r2,r3}
    0x010f2000, // MRS r2,CPSR
    0x0128f000  // MSR CPSR_f,r0
];
opcodes.forEach((opcode,family)=>{
    for(let cond=0;cond<16;cond++){
        const off=0x400+8*(16*family+cond);
        rom.writeUInt32LE((opcode|cond<<28)>>>0,off);
        rom.writeUInt32LE(0xeafffffe,off+4);
        seeds.push("0x"+(0x08000000+off).toString(16));
    }
});
fs.writeFileSync(dir+"/conditional.gba",rom);
fs.writeFileSync(dir+"/seeds.json",JSON.stringify({seeds,relocations:[]}));
JS
node "$root/tools/recompiler.js" "$d/conditional.gba" 400 --java-dir "$d/generated" --profile "$d/seeds.json" --no-cartridge
rm "$d/conditional.gba"
"${j}javac" --release 8 -d "$d/classes" "$d/generated/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ArmPredicationVectors.java"
"${j}java" -cp "$d/classes" com.gba2apk.game.ArmPredicationVectors
