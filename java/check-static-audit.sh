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
const calls=audit({entry:site,discarded:new Set(),budget:100,blocks:[
    {key:site,succs:[{addr:site+8,thumb:true}],auditBiosCalls:[{site,service:9}]},
    {key:site+9,succs:[],auditBiosCalls:[{site:site+12,service:9},{site:site+14,service:0x26}]},
    {key:site+13,succs:[],auditBiosCalls:[{site:site+12,service:9},{site:site+14,service:0x26}]},
    {key:site+20,succs:[],auditBiosCalls:[{site:site+20,service:0x26}]}
]}).coverage.biosCalls;
assert.equal(calls.emittedSites,4);
assert.deepEqual(calls.byService[9],{javaFallback:"ArcTan",armSites:1,thumbSites:1,entryReachableSites:2});
assert.deepEqual(calls.byService[0x26],{javaFallback:null,armSites:1,thumbSites:1,entryReachableSites:1});
assert.deepEqual(calls.sitesWithoutJavaFallback.map(s=>s.entryReachable),[true,false]);
// Fail if a fallback is added or removed without updating the inventory.
const src=require("node:fs").readFileSync(process.argv[4]+"/java/src/com/gba2apk/game/Game.java","utf8");
const swi=src.slice(src.indexOf("    void swi("),src.indexOf("    private static final int[] ARC_COEFFICIENTS"));
const runtime=[...swi.matchAll(/case (0x[0-9a-f]+|[0-9]+):/g)].map(m=>Number(m[1])).sort((a,b)=>a-b);
const allCalls=audit({entry:site,discarded:new Set(),budget:100,blocks:[{
    key:site,succs:[],auditBiosCalls:Array.from({length:256},(_,service)=>({site:site+4*service,service}))
}]}).coverage.biosCalls;
assert.equal(allCalls.emittedSites,43);
assert.deepEqual(allCalls.outsideBiosTable,{armSites:213,thumbSites:0,entryReachableSites:213});
assert.equal(allCalls.byService[0xff],undefined);
assert.deepEqual(Object.entries(allCalls.byService).filter(([_,r])=>r.javaFallback!==null).map(([k])=>Number(k)),runtime);
console.log("PASS faltantes por presupuesto, inventario separado y perfil vacío sin falsa compatibilidad");
NODE
node - "$d/predicated.gba" <<'NODE'
const fs=require("node:fs"),rom=Buffer.alloc(0x300);
const w=(offset,op)=>rom.writeUInt32LE(op>>>0,offset);
w(0,0xea00007e);rom[0xb2]=0x96;
[
    0x112fff13, // BXNE r3; no proved destination
    0x0591f000, // LDREQ pc,[r1]
    0x18bd8000, // LDMNE sp!,{pc}
    0x51a0f004, // MOVPL pc,r4
    0x812fff1e, // BXHI lr, return class
    0x112fff14, // second BX in the same Java block
    0xf12fff13, // NV is not a feasible exit
    0x128ff004, // ADDNE pc,pc,#4 has a closed static target
    0x0581f000, // STREQ pc,[r1] reads PC, does not write it
    0xe1a00000,
    0xeafffffe
].forEach((op,i)=>w(0x200+4*i,op));
fs.writeFileSync(process.argv[2],rom);
NODE
node "$root/tools/recompiler.js" "$d/predicated.gba" 100 --java-dir "$d/predicated" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/predicated.json"
node - "$d/predicated.json" <<'NODE'
const assert=require("node:assert/strict"),r=require(process.argv[2]);
const p=r.coverage.indirectTransfers.predicatedArm;
assert.equal(r.findings.unresolvedIndirect,0,"terminal and predicated unresolved counts remain separate");
assert.equal(p.emittedSites,6);assert.equal(p.entryGraphSites,6);
assert.deepEqual(p.examples.map(e=>[e.site-0x08000200,e.condition,e.family,e.kind]),[
    [0,1,"bx-register","dynamic"],[4,0,"ldr-pc-memory","dynamic"],
    [8,1,"ldm-pc","dynamic"],[12,5,"alu-pc","dynamic"],
    [16,8,"bx-register","return"],[20,1,"bx-register","dynamic"]
]);
assert.deepEqual(p.byFamily["bx-register"],{emittedSites:3,entryGraphSites:3,returnSites:1});
assert.ok(r.coverage.instructions.modes.arm.byMnemonic.str>0,"false-predicate path not discarded");
console.log("PASS conditional ARM PC writes counted separately; NV, closed PC-relative target and PC stores not counted");
NODE
node - "$d" <<'NODE'
const fs=require("node:fs"),dir=process.argv[2];
for(const variant of ["budget","rejected","speculative"]){
    const b=Buffer.alloc(0x400),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,variant==="speculative"?0xeafffffe:0xea00001e); // B 0x280
    w(0x280,variant==="rejected"?0xe7910012:0xeafffffe);
    if(variant==="speculative"){
        w(0x300,0xeafffffe);w(0x304,0xeafffffe);
        w(0x350,0x08000300);w(0x354,0x08000304);
    }
    fs.writeFileSync(dir+"/"+variant+".gba",b);
}
NODE
for spec in budget:1 rejected:2 speculative:2;do
    mode=${spec%:*};budget=${spec#*:}
    node "$root/tools/recompiler.js" "$d/$mode.gba" "$budget" --java-dir "$d/g-$mode" \
        --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/$mode.json"
done
node - "$d/budget.json" "$d/rejected.json" "$d/speculative.json" "$root/tools/translation-audit" <<'NODE'
const assert=require("node:assert/strict"),[cut,decode,spec,report]=process.argv.slice(2).map(require);
assert.equal(cut.findings.missingStaticEdges,1);
assert.equal(cut.findings.budgetTruncatedDirectTargets,1);
assert.deepEqual(cut.examples.budgetTruncatedDirectTargets,[{
    from:0x08000200,site:0x08000200,target:0x08000280,discarded:false,isa:"arm",
    phase:"entry-and-proven-roots",limit:1,reason:"budget-truncated"
}]);
assert.equal(decode.findings.budgetTruncatedDirectTargets,0);
assert.equal(decode.findings.rejectedDecoderTargets,1);
assert.equal(decode.findings.unloweredSites,1);
assert.equal(decode.examples.rejectedDecoderTargets[0].reason,"decoder-rejected");
assert.equal(spec.budgetReached,true);
assert.equal(spec.findings.budgetTruncatedDirectTargets,0);
assert.equal(spec.coverage.directBudgetFrontier.uniqueTargets,0);
// A reachable direct edge with no matching queue evidence remains unknown,
// even if the budget has been reached. A later-emitted edge is not missing.
const site=0x08000200,target=0x08000280;
const from={key:site,succs:[{addr:target,thumb:false,auditDirect:{from:site,site}}]};
const base={entry:site,blocks:[from],discarded:new Set(),budget:1};
assert.equal(report(base).findings.unclassifiedMissingEdges,1);
const pending=new Map([[site+":"+site+":"+target,{from:site,site,target,isa:"arm",phase:"declared-relocation",limit:1}]]);
assert.equal(report({...base,blocks:[from,{key:target,succs:[]}],pendingDirectAtLimit:pending}).coverage.directBudgetFrontier.uniqueTargets,0);
console.log("PASS pending direct edge, explicit decoder rejection, speculation and eventually emitted target counted separately");
NODE
