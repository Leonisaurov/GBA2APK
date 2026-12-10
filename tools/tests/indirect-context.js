"use strict";
const assert=require("node:assert/strict"),audit=require("../translation-audit"),ctx=audit.thumbTargetContext;
assert.deepEqual(ctx(0x4710,null),{register:2,preceding:"block-entry"});
assert.equal(ctx(0x4710,0x681a).preceding,"memory-load");
assert.equal(ctx(0x4710,0x6819).preceding,"no-adjacent-writer");
assert.equal(ctx(0x4710,0x601a).preceding,"no-adjacent-writer");
assert.equal(ctx(0x4710,0x4a00).preceding,"pc-relative-load");
assert.equal(ctx(0x4710,0x9a00).preceding,"stack-load");
assert.equal(ctx(0x4710,0xbc04).preceding,"stack-load");
assert.equal(ctx(0x4710,0xc804).preceding,"multiple-load");
assert.equal(ctx(0x46c7,0x4680).preceding,"register-move");
assert.equal(ctx(0x4710,0x3200).preceding,"immediate-or-arithmetic");
assert.equal(ctx(0x4487,0x2000),null);
const block=(key,preceding)=>({key,succs:[],auditExit:{kind:"dynamic",family:"bx-register",site:0x8000106,
    targetContext:ctx(0x4710,preceding)}});
const result=audit({entry:0x8000101,budget:50,discarded:new Set(),
    blocks:[block(0x8000101,0x681a),block(0x8000105,0x681a),block(0x8000107,null)]});
const s=result.coverage.indirectTransfers.thumbRegisterContext;
assert.equal(s.sites,1);
assert.deepEqual(s.byContext,{"thumb.bx-register/r0-r3/block-entry":{emittedSites:1,entryReachableSites:0},
    "thumb.bx-register/r0-r3/memory-load":{emittedSites:1,entryReachableSites:1}});
console.log("PASS adjacent writer categories are scoped to the jump register and preserve split-site reachability");

const singlePop={shape:"pop-single-bx",frameTail:"adjacent-nonvolatile-pop",selectionOffset:0,advanceBytes:4};
assert.deepEqual(ctx(0x4710,0xbc04,0xbc70).stackTransfer,singlePop);
assert.deepEqual(ctx(0x4710,0xbc25,0xb002).stackTransfer,
    {shape:"pop-multi-bx",frameTail:"adjacent-sp-release",selectionOffset:4,advanceBytes:12});
assert.deepEqual(ctx(0x4710,0x9a04).stackTransfer,
    {shape:"load-sp-bx",frameTail:"other",selectionOffset:16,advanceBytes:0});
for(const args of [[0x4710,0xbc02,0xbc70],[0x4710,0xbd04,0xbc70],[0x4710,null,0xbc70],[0x4697,0xbc04,0xbc70]])
    assert.equal(ctx(...args)?.stackTransfer,undefined);

function syntheticAudit(base){
    const mk=(key,previous,previous2)=>({key,succs:[],auditExit:{kind:"dynamic",family:"bx-register",site:base+6,
        targetContext:ctx(0x4710,previous,previous2)}});
    return audit({entry:base+1,budget:100,discarded:new Set(),blocks:[
        mk(base+1,0xbc04,0xbc70),mk(base+3,0xbc04,0xbc70),mk(base+5,0x9a04),mk(base+7,null)]});
}
for(const base of [0x08000100,0x080005c4]){
    const report=syntheticAudit(base),stack=report.coverage.indirectTransfers.thumbStackTransferShapes;
    assert.equal(stack.sites,1);
    assert.deepEqual(stack.byShape,{"load-sp-bx/other":{emittedSites:1,entryReachableSites:0},
        "pop-single-bx/adjacent-nonvolatile-pop":{emittedSites:1,entryReachableSites:1}});
    assert.equal(stack.examples.find(x=>x.entryReachable).site,base+6);
    assert.equal(report.findings.unresolvedIndirect,1);
    assert.equal(report.findings.indirectReturns,0);
}
if(process.argv.includes("--compiler")){
    const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),{execFileSync}=require("node:child_process"),
        root=path.resolve(__dirname,"../.."),d=fs.mkdtempSync(path.join(os.tmpdir(),"thumb-pop-bx-audit."));
    try{
        for(const [id,entry,bx,prefix,pop,expected] of [
            [0,0x300,0x306,0xbc70,0xbc04,"pop-single-bx/adjacent-nonvolatile-pop"],
            [1,0x426,0x42c,0xb002,0xbc25,"pop-multi-bx/adjacent-sp-release"]
        ]){
            const r=Buffer.alloc(2048);r[0xb2]=0x96;
            for(const [p,v] of [[0,0xea00007e],[0x200,0xe59f7000],[0x204,0xe12fff17],[0x208,0x08000001+entry]])
                r.writeUInt32LE(v,p);
            [0xb574,prefix,pop,0x4710].forEach((v,i)=>r.writeUInt16LE(v,entry+i*2));
            const rom=path.join(d,id+".gba"),out=path.join(d,"generated"+id),report=path.join(d,id+".json");
            fs.writeFileSync(rom,r);
            execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),rom,"64","--java-dir",out,"--no-cartridge",
               "--profile",path.join(root,"tools/profile-empty.json"),"--audit",report],{stdio:"pipe"});
            const got=JSON.parse(fs.readFileSync(report,"utf8")),shape=got.coverage.indirectTransfers.thumbStackTransferShapes;
            assert.deepEqual(shape.byShape[expected],{emittedSites:1,entryReachableSites:1});
            assert.equal(shape.examples[0].site,0x08000000+bx);
            assert.equal(got.findings.unresolvedIndirect,1);
            assert.equal(got.findings.indirectReturns,0);
        }
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("PASS observed POP→BX shapes, split contexts remain unresolved"+(process.argv.includes("--compiler")?", 2 detached compiler relocations":""));
