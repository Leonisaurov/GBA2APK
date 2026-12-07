#!/usr/bin/env bash
# Optional CLI → Java JVM regression; the temporary guest is wholly synthetic.
set -euo pipefail
umask 077
root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
scratch=$(mktemp -d "${TMPDIR:-/tmp}/gba-thumb-dma-stm.XXXXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
cat > "$scratch/StmDmaCheck.java" <<'JAVA'
package com.gba2apk.game;
final class StmDmaCheck {
    public static void main(String[] args) {
        if (!Program.NO_CARTRIDGE) throw new AssertionError("guest must be detached");
        Game g=new Game(new byte[0]);
        g.ww(0x020000ec,0x12345678);
        g.ww(0x020000f8,0x87654321);
        g.stepFrame(700000);
        if (g.rw(0x020000f0)!=42) throw new AssertionError("RAM call did not return 42");
        if (g.rw(0x020000f4)!=Integer.parseInt(args[1],16)) throw new AssertionError("DMA store width or base writeback changed");
        if (g.rw(0x020000ec)!=0x12345678 || g.rw(0x020000f8)!=0x87654321)
            throw new AssertionError("surrounding memory was changed");
        System.out.println("PASS Thumb DMA3 "+args[0]+" transfer, writeback, call/return, and canaries without cartridge");
    }
}
JAVA

for mode in 16-IWRAM 32-EWRAM; do
  for form in stm split word; do
    if [[ $form == stm ]]; then base_after=040000e0; else base_after=040000d4; fi
    out="$scratch/$mode-$form"
    mkdir -p "$out/generated" "$out/classes"
    node - "$out/stm.gba" "$mode" "$root" "$form" <<'NODE'
const fs=require("node:fs"), assert=require("node:assert/strict"), b=Buffer.alloc(0x200);
const {discoverArmStartupBanks,proveArmStartupBanks}=require(process.argv[4]+"/tools/crt-resource-audit");
const wide=process.argv[3]==="32-EWRAM", dst=wide?0x02000100:0x03000100;
const form=process.argv[5], mirror=dst+(wide?0x40000:0x8000);
const count=wide?1:2, ctrl=wide?0x8400:0x8000;
const h=(p,v)=>b.writeUInt16LE(v,p), w=(p,v)=>b.writeUInt32LE(v>>>0,p);
const lit=(p,r,pool)=>h(p,0x4800|(r<<8)|((pool-((p+4)&~3))/4));
const [base,sad,dad,cnt,enable]=wide?[4,0,2,7,3]:[0,1,2,3,4];
const stm=0xc000|(base<<8)|(1<<sad)|(1<<dad)|(1<<cnt);
// Reset branch → ARM LDR/BX → Thumb. Constant load order intentionally differs
// from the ascending STMIA register list, including nonconsecutive registers.
w(0,0xea00002e); w(0xc0,0xe59f0000); w(0xc4,0xe12fff10); w(0xc8,0x080000e1);
lit(0xe0,cnt,0x12c); lit(0xe2,sad,0x124); lit(0xe4,base,0x120); lit(0xe6,dad,0x128);
let p=0xe8;
if(form==="split") {lit(p,enable,0x138);p+=2;}
const emit=op=>{h(p,op);p+=2;};
if(form==="stm")emit(stm);
else{
    emit(0x6000|(base<<3)|sad);emit(0x6040|(base<<3)|dad);
    if(form==="split"){emit(0x8100|(base<<3)|cnt);emit(0x8140|(base<<3)|enable);}
    else emit(0x6080|(base<<3)|cnt);
}
const trigger=p-2;
lit(p,6,0x134); p+=2; emit(0x6070|base); // store base after trigger
// BX thunk called by BL preserves LR for the RAM code return.
lit(p,5,0x130); p+=2;
const veneer=0x110; emit(0xf000); emit(0xf800|((veneer-(p+2))>>1));
emit(0x6030); emit(0xe7fe);h(veneer,0x4728);
w(0x120,0x040000d4);w(0x124,0x08000150);w(0x128,mirror);
w(0x12c,form==="split"?count:(ctrl<<16)|count);w(0x138,ctrl);
w(0x130,dst|1); w(0x134,0x020000f0);
// Guest bank contains only MOVS r0,#42 and BX lr.
h(0x150,0x202a); h(0x152,0x4770);
const [bank,...extra]=proveArmStartupBanks(b);
assert.ok(bank); assert.equal(extra.length,0);
assert.equal(bank.site,0x08000000+trigger);
assert.deepEqual(bank.dma,form==="stm"?{base,stm:[sad,dad,cnt],writeback:true}:
    form==="split"?{base,value:enable,half:true}:{base,value:cnt});
assert.equal(bank.dest,dst); assert.equal(bank.dmaDest,mirror); assert.equal(bank.bytes,4); assert.deepEqual(bank.entryPoints,[dst|1]);
const negatives=[[0x110,0x46c0,2],[0x120,0x040000c8,4],[0x128,mirror+2,4],
    form==="split"?[0x138,0x9000,4]:[0x12c,0x90000001,4]];
if(form==="stm")negatives.push([trigger,stm|(1<<base),2],[trigger,stm^(1<<sad),2]);
if(form==="split")negatives.push([trigger-2,0x46c0,2]);
for(const [at,v,width] of negatives){
    const adverse=Buffer.from(b);
    if(width===2)adverse.writeUInt16LE(v,at);else adverse.writeUInt32LE(v,at);
    assert.deepEqual(discoverArmStartupBanks(adverse),[],form+" adverse "+at.toString(16)+":"+v.toString(16));
}
// Relocate the consumer root too: the crossing is rejected on the physical
// interval, not merely because its published entry no longer matches.
const atEdge=Buffer.from(b);
const edge=wide?0x0203fffc:0x03007ff8;
atEdge.writeUInt32LE(edge+(wide?0x40000:0x8000),0x128);
atEdge.writeUInt32LE(edge|1,0x130);
assert.equal(proveArmStartupBanks(atEdge)[0]?.dest,edge);
const crosses=Buffer.from(atEdge);
const largerCount=2*count;
crosses.writeUInt32LE(form==="split"?largerCount:((ctrl<<16)|largerCount)>>>0,0x12c);
assert.deepEqual(discoverArmStartupBanks(crosses),[],form+" physical boundary");
fs.writeFileSync(process.argv[2],b);
NODE
    if ! node "$root/tools/recompiler.js" "$out/stm.gba" 1000 --java-dir "$out/generated" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$out/audit.json" > "$out/translate.log" 2>&1; then
        cat "$out/translate.log" >&2; exit 1
    fi
    rm -- "$out/stm.gba"
    grep -q 'if(!(NativeCrtData.armBank0(g)))' "$out"/generated/JavaBlock*.java
    case $form in
        stm) guard=writeProvenDmaRamStm;;
        split) guard=writeProvenDmaRamHalf;;
        word) guard=writeProvenDmaRamBank;;
    esac
    grep -q "$guard" "$out"/generated/NativeCrtData.java
    if ! java -Xmx380m -XX:ActiveProcessorCount=2 -m jdk.compiler/com.sun.tools.javac.Main \
        -source 8 -target 8 -d "$out/classes" "$out"/generated/*.java \
        "$root"/java/src/com/gba2apk/game/*.java "$scratch/StmDmaCheck.java" > "$out/javac.log" 2>&1; then
        cat "$out/javac.log" >&2; exit 1
    fi
    java -Xmx96m -cp "$out/classes" com.gba2apk.game.StmDmaCheck "$mode/$form" "$base_after"
  done
done
