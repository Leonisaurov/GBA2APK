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
    function build(budget){
        const audit=path.join(root,"audit-"+budget+".json");
        execFileSync(process.execPath,[tool("recompiler.js"),cart,String(budget),"--java-dir",
            path.join(root,"out-"+budget),"--no-cartridge","--profile",tool("profile-empty.json"),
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
    assert.equal(regular.certifiesCompatibility,false);
    assert.throws(()=>summarize({...data,completeGameProven:true}),/scope/);
    const malformed=JSON.parse(JSON.stringify(data));
    malformed.coverage.indirectTransfers.byFamily["arm.bx-register"].entryReachableSites=2;
    assert.throws(()=>summarize(malformed),/exceeds/);
    malformed.coverage.missingRoutes.routes=1;
    assert.throws(()=>summarize(malformed),/breakdown/);
    console.log("PASS AOT frontier summary distinguishes cap exhaustion and unresolved indirect flow");
}finally{fs.rmSync(root,{recursive:true,force:true});}
