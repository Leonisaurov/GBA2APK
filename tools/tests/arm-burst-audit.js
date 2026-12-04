"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    run=require("node:child_process").execFileSync;
const root=path.join(__dirname,".."),shell=process.execPath,tmp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-burst-audit-"));
const BASE=0x08000000;
function make(dst,variant){
    const b=Buffer.alloc(0x800),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const branch=(p,t,c=14)=>w(p,(c<<28)|0x0a000000|(((t-p-8)>>2)&0xffffff));
    const lit=(p,r,q,v)=>{w(p,0xe59f0000|(r<<12)|(q-p-8));w(q,v);};
    b[0xb2]=0x96;branch(0,variant==="forced"?0x100:variant==="code-donor"?0xe0:0xc0);
    lit(0xc0,0,0x140,BASE+0x300);lit(0xc4,1,0x144,dst);w(0xc8,0xe3a02004);
    w(0xcc,0xe8b00030);w(0xd0,0xe8a10030);w(0xd4,0xe2522001);
    branch(0xd8,0xcc,variant==="wrong-loop"?0:1);branch(0xdc,0x100);
    if(variant==="code-donor"){branch(0xe0,0x300,1);branch(0xe4,0xc0);}
    lit(0x100,3,0x148,dst);w(0x104,0xe1a0e00f);w(0x108,0xe12fff13);
    branch(0x10c,0x10c);
    w(0x300,0xe1a0600e);w(0x304,0xe3a00009);w(0x308,0xe28f3000|(variant==="wrong-tag"?8:9));
    w(0x30c,0xe28fe000);w(0x310,0xe12fff13);w(0x314,0xe12fff16);
    h(0x318,0x3007);h(0x31a,0x4770);w(0x31c,0x89abcdef);
    return b;
}
function exec(label,dst,variant,audit=true){
    const dir=path.join(tmp,label);fs.mkdirSync(dir);
    const rom=path.join(dir,"fixture.gba"),profile=path.join(dir,"profile.json"),report=path.join(dir,"audit.json"),java=path.join(dir,"java");
    fs.writeFileSync(rom,make(dst,variant));
    fs.writeFileSync(profile,JSON.stringify({seeds:variant==="forced"?[BASE+0xc0]:[],relocations:[]}));
    run(shell,[path.join(root,"recompiler.js"),rom,"1600","--no-cartridge","--typed-crt","--java-dir",java,
        "--profile",profile,...(audit?["--audit",report]:[])],{stdio:"pipe"});
    return {java,report:audit?JSON.parse(fs.readFileSync(report,"utf8")):null};
}
const content=dir=>fs.readdirSync(dir).sort().map(n=>[n,fs.readFileSync(path.join(dir,n),"utf8")]);
try{
    for(const dst of [0x03003000,0x02001000]){
        const {report,java}=exec("plain-"+dst,dst,"plain"),q=report.armSoftwareBurstCopy;
        assert.equal(q.producerReceipts,1);assert.equal(q.interworkingReceipts,1);assert.equal(q.requiresLiveInstall,true);
        assert.equal(q.examples[0].destination,dst);assert.equal(q.examples[0].interworking.opaqueBytes,4);
        assert.equal(report.coverage.codeDomains.installedBanks.banks,0);
        assert.deepEqual(content(java),content(exec("plain-no-audit-"+dst,dst,"plain",false).java));
    }
    const tag=exec("wrong-tag",0x03003000,"wrong-tag").report.armSoftwareBurstCopy;
    assert.equal(tag.producerReceipts,1);assert.equal(tag.interworkingReceipts,0);
    for(const name of ["forced","wrong-loop","code-donor"]){
        const {report}=exec(name,0x03003000,name),q=report.armSoftwareBurstCopy;
        assert.equal(q.producerReceipts,0,name);
        assert.equal(q.interworkingReceipts,0,name);
        assert.equal(q.rootedDonorConflicts,name==="code-donor"?1:0);
    }
    console.log("PASS audit-only ARM burst: IWRAM/EWRAM, wrong mode/branch, forced root, compiled donor conflict, Java byte identity");
} finally {fs.rmSync(tmp,{recursive:true,force:true});}
