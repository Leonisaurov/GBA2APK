"use strict";

// Exercise the real CLI and independent data-fence authority, without a
// preload or mocks. The initialized-data role comes from the fixture layout.
const assert=require("node:assert/strict");
const fs=require("node:fs"), os=require("node:os"), path=require("node:path");
const {createHash}=require("node:crypto"),{execFileSync}=require("node:child_process");
const {make,specs}=require("./crt-complete-interval-holdout");
const B=0x08000000, cwd=path.resolve(__dirname,"../..");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"closed-startup-data-fence-cli-"));

function run(fixture,tag,evidence){
    const next=path.join(dir,tag), audit=next+".json";
    const args=["tools/recompiler.js",fixture,"128","--no-cartridge","--profile",
        "tools/profile-empty.json","--java-dir",next,"--audit",audit];
    if(evidence!==undefined){
        const layout=next+".layout.json";
        fs.writeFileSync(layout,JSON.stringify(evidence));
        args.push("--closed-startup-data-fence",layout);
    }
    execFileSync(process.execPath,args,{cwd,stdio:"pipe"});
    return {audit:JSON.parse(fs.readFileSync(audit,"utf8")),
        files:Object.fromEntries(fs.readdirSync(next).map(f=>[f,fs.readFileSync(path.join(next,f))]))};
}
try{
    for(const [i,s] of specs.entries()){
        const {rom,n}=make(s), start=B+s.data;
        // Deliberately instruction-shaped initialized data. These words are
        // not reached by any encoded reset path, but the actual startup
        // source literal points here, so stock speculation admits them.
        rom.writeUInt32LE(0xe1a00000,s.data);
        rom.writeUInt32LE(0xe12fff1e,s.data+4);
        const evidence={romSha256:createHash("sha256").update(rom).digest("hex"),
            ranges:[{start,bytes:n,kind:"initialized-data",id:"crt-data",
                hexBytes:rom.subarray(s.data,s.data+n).toString("hex")}]};
        const fixture=path.join(dir,`case-${i}.gba`);
        fs.writeFileSync(fixture,rom);
        const stock=run(fixture,`${i}-stock`);
        const fenced=run(fixture,`${i}-fenced`,evidence);
        const unproved=run(fixture,`${i}-wrong-hash`,{...evidence,romSha256:"0".repeat(64)});
        const tag=`0x${start.toString(16)}:`;
        const contains=out=>Object.entries(out.files).some(([file,data])=>/^JavaBlock\d+\.java$/.test(file)&&data.includes(tag));
        assert.equal(contains(stock),true);
        assert.equal(contains(fenced),false);
        assert.equal(stock.audit.translatedBlocks,fenced.audit.translatedBlocks+1);
        assert.equal(stock.audit.reachableEmittedBlocks,fenced.audit.reachableEmittedBlocks);
        assert.deepEqual(stock.audit.findings,fenced.audit.findings);
        assert.deepEqual(stock.audit.coverage,fenced.audit.coverage);
        assert.equal(stock.audit.closedStartupDataFence,undefined);
        assert.deepEqual(fenced.audit.closedStartupDataFence,{status:"certified",blocked:1});
        assert.deepEqual(unproved.audit.closedStartupDataFence,{status:"unproved",blocked:0});
        assert.deepEqual(unproved.files,stock.files);
    }
    console.log("Closed startup data fence CLI: two relocated copies lose only their false ARM seed; wrong-hash Java byte-identical");
}finally{
    fs.rmSync(dir,{recursive:true,force:true});
}
