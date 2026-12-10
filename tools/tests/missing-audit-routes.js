"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),a=require("node:assert/strict"),
    {execFileSync}=require("node:child_process"),audit=require("../translation-audit");
const d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-audit-routes-")),tools=path.resolve(__dirname,"..");
try{
    for(const [id,opcode,cap,expected] of [
        ["completed-callee",0xeb00003e,2,["link-continuation"]],
        ["both-pending",0xeb00003e,1,["encoded-target","link-continuation"]],
        ["same-address",0x1bffffff,1,["encoded-target","link-continuation"]],
        ["uncapped",0xeb00003e,32,[]]
    ]){
        const rom=Buffer.alloc(0x400);rom.writeUInt32LE(0xea00007e,0);rom[0xb2]=0x96;
        rom.writeUInt32LE(opcode,0x200);rom.writeUInt32LE(0xeafffffe,0x204);rom.writeUInt32LE(0xeafffffe,0x300);
        const file=path.join(d,id+".gba"),out=path.join(d,id),report=out+".json";
        fs.writeFileSync(file,rom);
        execFileSync(process.execPath,[path.join(tools,"recompiler.js"),file,String(cap),"--java-dir",out,
            "--profile",path.join(tools,"profile-empty.json"),"--no-cartridge","--audit",report],{stdio:"pipe"});
        const r=JSON.parse(fs.readFileSync(report,"utf8")).coverage.missingRoutes.examples.filter(x=>x.site===0x08000200);
        a.deepEqual(r.map(x=>x.kind).sort(),expected,id);
        a.ok(r.every(x=>x.condition===opcode>>>28&&x.reason==="budget-truncated"),id);
    }
    const A=0x08000200,B=0x08000220,T=0x08000300;
    for(const reverse of [false,true]){
        const first=[{addr:T},{addr:B}];if(reverse)first.reverse();
        const r=audit({entry:A,blocks:[{key:A,succs:first},{key:B,succs:[
            {addr:T,auditDirect:{from:B,site:B},auditRoute:{kind:"encoded-target",condition:1}}
        ]}],discarded:new Set(),budget:2,pendingDirectAtLimit:new Map([[`${B}:${B}:${T}`,{from:B,site:B,target:T}]])});
        a.deepEqual(r.coverage.missingRoutes.byReason,{"unclassified":1,"budget-truncated":1});
    }
    console.log("PASS missing-route audit separates encoded branches, BL continuations and untracked routes");
}finally{fs.rmSync(d,{recursive:true,force:true});}
