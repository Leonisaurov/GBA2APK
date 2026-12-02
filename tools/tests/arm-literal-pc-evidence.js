"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),
    {execFileSync}=require("node:child_process"),tools=path.resolve(__dirname,".."),base=0x08000000;
const d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-ldrpc-evidence-"));
try{
    for(const [name,cond,pool,target,cap,proved] of [
        ["al-plus",14,0x300,base+0x281,16,true],["ne-minus",1,0x1a0,base+0x280,16,true],
        ["budget",14,0x300,base+0x280,1,true],["literal-target-alias",1,0x300,base+0x300,16,false],
        ["header-pool",1,0xa0,base+0x280,16,false],["rotated-pool",1,0x301,base+0x280,16,false],
        ["ram-destination",1,0x300,0x03001200,16,false],["pool-at-fallthrough",1,0x204,base+0x280,16,false]
    ]){
        const rom=Buffer.alloc(0x400),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),disp=pool-0x208;
        w(0,0xea00007e);rom[0xb2]=0x96;
        w(0x200,(cond<<28)|(disp>=0?0x059ff000:0x051ff000)|Math.abs(disp));
        w(0x204,0xeafffffe);w(0x208,0xeafffffe);w(0x280,0xeafffffe);w(pool&~3,target);
        const input=path.join(d,name+".gba"),out=path.join(d,name),report=out+".json";
        fs.writeFileSync(input,rom);
        execFileSync(process.execPath,[path.join(tools,"recompiler.js"),input,String(cap),"--java-dir",out,
            "--profile",path.join(tools,"profile-empty.json"),"--no-cartridge","--audit",report],{stdio:"pipe"});
        const a=JSON.parse(fs.readFileSync(report,"utf8"));
        if(cond!==14)
            assert.equal(a.coverage.indirectTransfers.predicatedArm.examples.some(row=>row.site===base+0x200),!proved,name);
        else assert.ok(!a.examples.indirect.some(row=>row.site===base+0x200),name);
        if(cap===1)assert.deepEqual(a.coverage.missingRoutes.examples,[{from:base+0x200,site:base+0x200,
            target:base+0x280,kind:"rom-literal-target",condition:14,reason:"budget-truncated"}]);
    }
    console.log("PASS ROM LDR PC audit proves only bounded aligned literal entries, with a missing-route budget control");
}finally{fs.rmSync(d,{recursive:true,force:true});}
