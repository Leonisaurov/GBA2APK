#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
node "$root/java/tests/fixture.js" "$d/input.gba"
for budget in 1 100;do
    node "$root/tools/recompiler.js" "$d/input.gba" "$budget" --java-dir "$d/code-$budget" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$budget.json"
done
node - "$d/1.json" "$d/100.json" "$root" <<'NODE'
const assert=require("node:assert/strict"),few=require(process.argv[2]),wide=require(process.argv[3]);
assert.equal(few.budgetReached,true);
assert.equal(few.findings.missingStaticEdges,1);
assert.equal(few.findings.unresolvedIndirect,0);
assert.equal(wide.budgetReached,false);
assert.equal(wide.findings.missingStaticEdges,0);
assert.ok(wide.reachableEmittedBlocks>few.reachableEmittedBlocks);
assert.equal(wide.completeGameProven,false);
assert.ok(wide.coverage.instructions.modes.arm.uniqueSites>few.coverage.instructions.modes.arm.uniqueSites);
for(const mode of Object.values(wide.coverage.instructions.modes))
    assert.equal(mode.uniqueSites,Object.values(mode.byMnemonic).reduce((a,b)=>a+b,0));
assert.ok(wide.coverage.instructions.modes.arm.byMnemonic.ldr>0);
assert.ok(wide.coverage.instructions.modes.arm.byCondition.al>0);
assert.equal(wide.coverage.instructions.modes.arm.byMnemonic.al,undefined);
for(const field of ["graphics","audio","text","startupAndMemory","indirectCalls"])
    assert.equal(typeof wide.coverage.typedModels[field],"object");
assert.deepEqual(wide.profileInputs,{seedCount:0,observedStarts:0,requestedRelocations:0,explicitThumbRange:false});
const audit=require(process.argv[4]+"/tools/translation-audit");
const {disasmARM}=require(process.argv[4]+"/tools/arm"),site=0x08000400;
const samples=[0x01d120d4,0xe10f2000,0x00100291,0xee000110,0xf2800001,0x13a00001];
const asmBlock={key:site,succs:[],lines:samples.map((w,i)=>`/* 0x${(site+4*i).toString(16)}: ${disasmARM(w,site+4*i)} */`)};
const modes=audit({entry:site,blocks:[asmBlock],discarded:new Set(),budget:100}).coverage.instructions.modes;
assert.deepEqual(modes.arm.byMnemonic,{add:1,ldrsb:1,mov:1,mrs:1,muls:1,other:1});
assert.deepEqual(modes.arm.byCondition,{al:2,eq:2,ne:1,nv:1});
const f=audit.indirectFamily;
for(const [thumb,op,label] of [
    [true,0x4708,"bx-register"],[true,0x4687,"mov-pc-register"],[true,0x44af,"add-pc-register"],
    [true,0xf820,"bl-suffix"],[true,0xbd04,"pop-pc"],[true,0xca00,"ldm-empty-list-pc"],
    [false,0xe59ff008,"ldr-pc-literal"],[false,0xe591f000,"ldr-pc-memory"],
    [false,0xe8bd800f,"ldm-pc"],[false,0xe1a0f002,"alu-pc"],[false,0xe12fff1c,"bx-register"]
])assert.equal(f(thumb,op),label);
const blocks=[
    {key:0x100, succs:[{addr:0x200,thumb:true}],auditExit:{site:0x108,kind:"dynamic",family:"ldm-pc"}},
    {key:0x201, succs:[],auditExit:{site:0x204,kind:"dynamic",family:"bx-register"}},
    {key:0x203, succs:[],auditExit:{site:0x204,kind:"dynamic",family:"bx-register"}},
    {key:0x301, succs:[],auditExit:{site:0x308,kind:"dynamic",family:"bx-register"}},
    {key:0x401, succs:[],auditExit:{site:0x408,kind:"return",family:"bx-register"}},
    {key:0x501, succs:[],aliasOf:0x100,auditExit:{site:0x508,kind:"dynamic",family:"bx-register"}}
];
const inventory=audit({entry:0x100,blocks,discarded:new Set(),budget:100}).coverage.indirectTransfers;
assert.equal(inventory.emittedSites,3);
assert.deepEqual(inventory.byFamily,{"arm.ldm-pc":{emittedSites:1,entryReachableSites:1},
    "thumb.bx-register":{emittedSites:2,entryReachableSites:1}});
const suffixBlocks=blocks.concat(
    {key:0x601,succs:[],auditLiteralReads:[0x608],auditExit:{site:0x60a,kind:"dynamic",family:"bl-suffix"}},
    {key:0x701,succs:[],auditExit:{site:0x708,kind:"dynamic",family:"bl-suffix"},
        auditThumbLinks:[{producer:0x700,suffix:0x708,target:0x751,form:"linear"}]}
);
const suffix=audit({entry:0x601,blocks:suffixBlocks,discarded:new Set(),budget:100}).coverage.indirectTransfers.thumbLinkHalves;
assert.equal(suffix.suffixSites,2);
assert.equal(suffix.suffixSitesOverlappingWordLiteral,1);
assert.equal(suffix.entryGraphSuffixSitesOverlappingWordLiteral,1);
assert.equal(suffix.suffixSitesWithProvenIncomingLink,1);
console.log("PASS faltantes por presupuesto, inventario separado y perfil vacío sin falsa compatibilidad");
NODE
