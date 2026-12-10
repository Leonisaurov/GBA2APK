"use strict";

// The two opt-ins prove distinct effects. A disjoint destination is not
// permission to combine proof models or publish a partial mixed compilation.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const os=require("node:os");
const path=require("node:path");
const {spawnSync}=require("node:child_process");
const {fixture,layouts}=require("./fragmented-wram-live");
const {flag:wram}=require("../staged-rooted-wram");
const fast="--typed-rooted-bios-fastset-copy";
const root=path.resolve(__dirname,"../..");
const script=path.join(root,"tools/recompiler.js");

const layout=layouts[1]; // DMA donors/image in EWRAM; FastSet writes only IWRAM.
const dmaOnly=fixture(layout,"complete",true).rom;
dmaOnly.fill(0xff,layout.prefix,layout.prefix+2);
dmaOnly.fill(0xff,layout.suffix,layout.suffix+10);
const mixed=Buffer.from(dmaOnly);
function branch(rom,at,to){
    rom.writeUInt32LE((0xea000000|(((to-at-8)>>2)&0xffffff))>>>0,at);
}
branch(mixed,0,0x100);
for(const [i,v] of [0x08000850,0x03000100,8].entries()){
    const pc=0x100+i*4,slot=0x128+i*4;
    mixed.writeUInt32LE((0xe59f0000|(i<<12)|(slot-pc-8))>>>0,pc);
    mixed.writeUInt32LE(v,slot);
}
mixed.writeUInt32LE(0xef0c0000,0x10c);
branch(mixed,0x110,layout.start);
for(let i=0;i<8;i++)mixed.writeUInt32LE(0x12345678+i,0x850+i*4);
const fastOnly=Buffer.from(mixed);
branch(fastOnly,0x110,0x110);

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"rooted-fastset-wram-combination-"));
try{
    const profile=path.join(tmp,"profile.json");
    fs.writeFileSync(profile,'{"seeds":[],"relocations":[]}');
    function run(name,rom,options,withAudit=false){
        const input=path.join(tmp,name+".gba"),out=path.join(tmp,name+"-java"),audit=path.join(tmp,name+".json");
        fs.writeFileSync(input,rom,{flag:"wx"});
        const r=spawnSync(process.execPath,[script,input,"256","--profile",profile,"--java-dir",out,
            "--no-cartridge",...options,...(withAudit?["--audit",audit]:[])],
        {cwd:root,encoding:"utf8",timeout:120000,maxBuffer:4*1024*1024});
        if(r.error)throw r.error;
        assert.equal(r.signal,null,r.stderr);
        return {r,out,audit};
    }
    function success(row){
        assert.equal(row.r.status,0,row.r.stdout+row.r.stderr);
        assert(fs.existsSync(path.join(row.out,"Program.java")));
        return row;
    }
    function audit(row){
        return JSON.parse(fs.readFileSync(row.audit,"utf8")).typedRootedBiosFastSetCopy;
    }
    const lowered=success(run("fast-positive",fastOnly,[fast],true));
    const report=audit(lowered);
    assert.equal(report.status,"lowered");
    assert.deepEqual(report.sites,[{site:0x0800010c,source:0x08000850,destination:0x03000100,words:8}]);
    assert(fs.existsSync(path.join(lowered.out,"RootedFastSetCopy.java")));

    const admitted=success(run("dma-positive",dmaOnly,[wram]));
    assert.match(admitted.r.stderr,/\[rooted-wram\] additive\b/);
    assert(fs.existsSync(path.join(admitted.out,"FragmentedThumbCodeRegistration.java")));

    const mixedFast=success(run("mixed-fast-only",mixed,[fast],true));
    assert.deepEqual([audit(mixedFast).status,audit(mixedFast).reason,audit(mixedFast).sites],
        ["indeterminate","unsupported-arm-flow",[]]);
    assert(!fs.existsSync(path.join(mixedFast.out,"RootedFastSetCopy.java")));

    const mixedWram=success(run("mixed-wram-only",mixed,[wram]));
    assert.match(mixedWram.r.stderr,/\[rooted-wram\] initializers-base-wram\b/);
    assert(!fs.existsSync(path.join(mixedWram.out,"FragmentedThumbCodeRegistration.java")));

    for(const [i,flags] of [[fast,wram],[wram,fast]].entries()){
        const {r,out,audit:json}=run("mixed-both-"+i,mixed,flags,true);
        assert.equal(r.status,1,r.stdout+r.stderr);
        assert.match(r.stderr,/Opción incompatible con --prove-rooted-fragmented-wram: --typed-rooted-bios-fastset-copy(?:\s|$)/);
        assert(!fs.existsSync(out),"rejected combination published Java");
        assert(!fs.existsSync(json),"rejected combination published audit");
    }
    assert(!fs.readdirSync(tmp).some(n=>n.startsWith(".gba-rooted-wram-stage-")));
    console.log("Rooted FastSet/WRAM combination: 2 isolated admissions, 2 mixed single-proof refusals, 2 atomic dual-flag refusals");
}finally{
    fs.rmSync(tmp,{recursive:true,force:true});
}
