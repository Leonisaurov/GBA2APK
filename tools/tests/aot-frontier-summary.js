"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"), os=require("node:os"), path=require("node:path");
const {execFileSync}=require("node:child_process");
const {summarize}=require("../aot-frontier-summary");
const root=fs.mkdtempSync(path.join(os.tmpdir(),"gba-aot-summary-"));
const tool=name=>path.join(__dirname,"..",name);
try {
    const rom=Buffer.alloc(0x200);
    const w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    w(0,0xea00002e);         // ARM reset to 0xc0
    w(0xc0,0xea000016);      // Skip an unused region, branch to 0x120
    w(0x120,0xe12fff10);     // Unknown ARM BX r0
    const cart=path.join(root,"test.gba");
    fs.writeFileSync(cart,rom);
    function build(budget, input=cart, name=budget){
        const audit=path.join(root,"audit-"+name+".json");
        execFileSync(process.execPath,[tool("recompiler.js"),input,String(budget),"--java-dir",
            path.join(root,"out-"+name),"--no-cartridge","--profile",tool("profile-empty.json"),
            "--audit",audit,"--audit-rooted-rom-cfg"],{stdio:"pipe"});
        const data=JSON.parse(fs.readFileSync(audit,"utf8"));
        const cli=JSON.parse(execFileSync(process.execPath,[tool("aot-frontier-summary.js"),audit],{encoding:"utf8"}));
        assert.deepEqual(cli,summarize(data));
        return [cli,data];
    }
    const [small]=build(1),[regular,data]=build(32);
    assert.equal(small.directMissingRoutes.byReason["budget-truncated"],1);
    assert.equal(regular.directMissingRoutes.total,0);
    assert.deepEqual(regular.indirectFamilies,[{family:"arm.bx-register",emitted:1,entryGraph:1}]);
    assert.equal(regular.rootedControlFlow.status,"indeterminate");
    assert.deepEqual(regular.rootedControlFlow.byReason,{"unsupported-rooted-transfer":{arm:1,thumb:0}});
    assert.deepEqual(small.rootedControlFlow.byReason,{"missing-decoded-entry":{arm:1,thumb:0}});
    const older=JSON.parse(JSON.stringify(data));
    delete older.codeDiscovery.rootedRomCfg.unresolvedByReason;
    assert.equal(summarize(older).rootedControlFlow.byReason,null);
    older.codeDiscovery.rootedRomCfg.reason="inventory-budget";
    assert.equal(summarize(older).rootedControlFlow.analysisStop,"inventory-budget");
    const many=Buffer.alloc(0x500);
    const mword=(p,v)=>many.writeUInt32LE(v>>>0,p);
    mword(0,0xea00002e);
    for(let i=0;i<40;i++){
        const p=0xc0+4*i,target=0x240+4*i;
        mword(p,0x0a000000|((target-p-8)/4)); // BEQ; both raw branch edges auditable
        mword(target,0xe12fff10);
    }
    mword(0x160,0xe59f0000); // LDR r0,[pc,#0], Thumb target at 0x380
    mword(0x164,0xe12fff10);
    mword(0x168,0x08000381);
    many.writeUInt16LE(0x4710,0x380);  // BX r2, unresolved in Thumb
    const manyCart=path.join(root,"many.gba");
    fs.writeFileSync(manyCart,many);
    const [all,allData]=build(256,manyCart,"many");
    assert.equal(allData.codeDiscovery.rootedRomCfg.unresolvedExamples.length,32);
    assert.equal(all.rootedControlFlow.unresolved,41);
    assert.deepEqual(all.rootedControlFlow.byReason,{"unsupported-rooted-transfer":{arm:40,thumb:1}});
    assert.equal(regular.certifiesCompatibility,false);
    for(const phase of [0,1]){
        const image=Buffer.alloc(0x200),pc=0x100+phase*2,base=0x08000000,
            target=pc+4+12,key=base+target+1;
        image.writeUInt32LE(0xea00002e,0);
        image.writeUInt32LE(0xe59f1000,0xc0);
        image.writeUInt32LE(0xe12fff11,0xc4);
        image.writeUInt32LE(base+pc+1,0xc8);
        image.writeUInt16LE(0x4678,pc);    // MOV r0,PC
        image.writeUInt16LE(0x300c,pc+2);  // ADDS r0,#12
        image.writeUInt16LE(0x4687,pc+4);  // MOV PC,r0 (must remain Thumb)
        image.writeUInt16LE(0xe7fe,target);
        const fixture=path.join(root,"mov-"+phase+".gba");
        fs.writeFileSync(fixture,image);
        const [summary,report]=build(32,fixture,"mov-"+phase);
        assert.equal(summary.rootedControlFlow.unresolved,0);
        const edges=report.codeDiscovery.rootedRomCfg.indirectExamples;
        assert(edges.some(e=>e.from===base+pc+5&&e.key===key&&e.operand===base+target));
    }
    // A linked return removes the continuation from the final frontier, not
    // from the history of hypotheses. Check both tagging modes via stock CLI.
    for(const thumb of [false,true]){
        const base=0x08000000,entry=thumb?0x100:0xc0,callee=entry+0x20,
            after=entry+4,mode=thumb?"thumb":"arm",tag=offset=>base+offset+Number(thumb);
        for(const closed of [true,false]){
            const image=Buffer.alloc(0x200);
            image.writeUInt32LE(0xea00002e,0);
            if(thumb){
                image.writeUInt32LE(0xe59f0000,0xc0); // LDR r0,[pc,#0]; BX r0
                image.writeUInt32LE(0xe12fff10,0xc4);
                image.writeUInt32LE(tag(entry),0xc8);
                image.writeUInt16LE(0xf000,entry);   // BL +0x1c from architectural PC
                image.writeUInt16LE(0xf80e,entry+2);
                image.writeUInt16LE(0xe7fe,after);   // B .
                image.writeUInt16LE(closed?0x4770:0x4710,callee); // BX LR or BX r2
            }else{
                image.writeUInt32LE(0xeb000006,entry); // BL +0x18 from architectural PC
                image.writeUInt32LE(0xeafffffe,after); // B .
                image.writeUInt32LE(closed?0xe12fff1e:0xe12fff12,callee);
            }
            const name=mode+(closed?"-linked":"-open"),fixture=path.join(root,name+".gba");
            fs.writeFileSync(fixture,image);
            const [summary,report]=build(32,fixture,name);
            const cfg=report.codeDiscovery.rootedRomCfg;
            assert.equal(cfg.returnCandidates,1);
            assert.deepEqual(cfg.returnCandidateExamples,[{from:tag(entry),key:tag(after),kind:"return-candidate"}]);
            assert.equal(cfg.linkedReturnEdges,Number(closed));
            if(closed){
                assert.deepEqual(cfg.linkedReturnExamples,[
                    {call:tag(entry),from:tag(callee),key:tag(after),kind:"direct-bl-to-bx-lr"}
                ]);
                assert.equal(summary.rootedControlFlow.status,"closed-within-model");
                assert.equal(summary.rootedControlFlow.unresolved,0);
                assert.deepEqual(summary.rootedControlFlow.byReason,{});
            }else{
                const counts={arm:Number(!thumb),thumb:Number(thumb)};
                assert.equal(summary.rootedControlFlow.status,"indeterminate");
                assert.equal(summary.rootedControlFlow.unresolved,2);
                assert.deepEqual(summary.rootedControlFlow.byReason,{
                    "unproved-call-continuation":counts,"unsupported-rooted-transfer":counts
                });
            }
        }
    }
    assert.throws(()=>summarize({...data,completeGameProven:true}),/scope/);
    assert.equal(regular.reservedScheduling,null);
    assert.deepEqual(summarize({...data,boundedDirectFrontier:{status:"no-reservable-capacity"}})
        .reservedScheduling,{status:"no-reservable-capacity"});
    const variant={...data,boundedDirectFrontier:{initialBlocks:12,usedBlocks:16,limit:16,
        reservedAttempts:3,selected:[
            {kind:"thumb-potential-link-return",key:0x08000105,from:0x08000101,site:0x08000100,admitted:true},
            {kind:"thumb-encoded-target",key:0x08000145,from:0x08000105,site:0x08000104,admitted:false},
            {kind:"thumb-encoded-target",key:0x08000149,from:0x08000109,site:0x08000108,admitted:true}
        ],pendingCertifiedSampleAtLimit:[0x08000119]}};
    assert.deepEqual(summarize(variant).reservedScheduling,{status:"ran",quota:3,initialBlocks:12,
        usedBlocks:16,limit:16,promotedAttempts:3,byKind:{
            "thumb-encoded-target":{attempts:2,admitted:1},
            "thumb-potential-link-return":{attempts:1,admitted:1}
        },sampledPending:1,displacements:null});
    const row=variant.boundedDirectFrontier;
    assert.throws(()=>summarize({...variant,boundedDirectFrontier:{...row,reservedAttempts:2}}),/samples/);
    assert.throws(()=>summarize({...variant,boundedDirectFrontier:{...row,usedBlocks:15}}),/pending/);
    assert.throws(()=>summarize({...variant,boundedDirectFrontier:{...row,selected:[
        {...row.selected[0],admitted:1}
    ]}}),/receipt/);
    const malformed=JSON.parse(JSON.stringify(data));
    malformed.coverage.indirectTransfers.byFamily["arm.bx-register"].entryReachableSites=2;
    assert.throws(()=>summarize(malformed),/exceeds/);
    malformed.coverage.indirectTransfers.byFamily["arm.bx-register"].entryReachableSites=1;
    malformed.codeDiscovery.rootedRomCfg.unresolvedByReason["unsupported-rooted-transfer"].arm=2;
    assert.throws(()=>summarize(malformed),/rooted reason breakdown/);
    malformed.codeDiscovery.rootedRomCfg.unresolvedByReason["unsupported-rooted-transfer"].arm=1;
    malformed.coverage.missingRoutes.routes=1;
    assert.throws(()=>summarize(malformed),/breakdown/);
    console.log("PASS AOT frontier summary groups 41 original-byte unresolved sites by reason and mode independently of the 32 example limit and counts only final linked or open frontiers");
}finally{fs.rmSync(root,{recursive:true,force:true});}
