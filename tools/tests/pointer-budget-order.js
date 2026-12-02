"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const root=path.resolve(__dirname,"../.."),keep=process.argv[2],dir=keep??fs.mkdtempSync(path.join(os.tmpdir(),"gba-pointer-priority-"));
const addr=offset=>0x08000000+offset;
try{
    for(const [name,budget,known,early] of [
        ["entry-direct",5,true,false],["pointer-early",5,false,true],
        ["pointer-starved",5,false,false],["direct-after-discovery",3,false,true]
    ]){
        const b=Buffer.alloc(0x800),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
        const branch=(p,d,link=false)=>w(p,(link?0xeb000000:0xea000000)|((d-p-8)>>2&0xffffff));
        branch(0,0x200);b[0xb2]=0x96;
        // Three plausible code roots whose words are encountered before the
        // only pointer to the live callback, unless we permute their table.
        const ordered=early?[0x300,0x500,0x510,0x520]:[0x500,0x510,0x520,0x300];
        ordered.forEach((target,i)=>w(0x100+4*i,addr(target)));
        for(const x of [0x500,0x510,0x520])branch(x,x);
        if(known)branch(0x200,0x300);
        else{
            // Runtime reaches 0x300 by a WRAM store/load across blocks.
            // There is no ARM/Thumb data-flow proof for this remote pair.
            w(0x200,0xe3a02402); // MOV r2,#0x02000000
            w(0x204,0xe28f30f4); // ADR r3 to 0x08000300
            w(0x208,0xe5823000); // STR r3,[r2]
            branch(0x20c,0x230);
            w(0x230,0xe5923000); // LDR r3,[r2]
            w(0x234,0xe12fff13); // BX r3
        }
        branch(0x300,0x340,true);
        w(0x304,0xe3a050a5);branch(0x308,0x304);
        w(0x340,0xe3a06065);w(0x344,0xe12fff1e);
        const file=path.join(dir,name+".gba"),out=path.join(dir,name),audit=path.join(dir,name+".json");
        fs.writeFileSync(file,b);
        execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),file,String(budget),"--java-dir",out,
            "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--audit",audit]);
        const r=JSON.parse(fs.readFileSync(audit,"utf8")),a=r.coverage.directBudgetFrontier,
            code=fs.readdirSync(out).filter(x=>/^JavaBlock.*\.java$/.test(x)).map(x=>fs.readFileSync(path.join(out,x),"utf8")).join("\n");
        const emitted=x=>code.includes("case 0x"+addr(x).toString(16)+":");
        assert.ok(r.budgetReached,name);
        assert.equal(emitted(0x300),name!=="pointer-starved",name+" root");
        assert.equal(emitted(0x340),known||name==="pointer-early",name+" callee");
        if(known){
            assert.equal(r.findings.missingStaticEdges,0);
            assert.equal(r.findings.unresolvedIndirect,0);
        }else assert.equal(r.findings.unresolvedIndirect,1,"WRAM origin intentionally open in entry graph");
        if(name==="direct-after-discovery"){
            assert.equal(a.entryGraphTargets,0);
            assert.ok(a.examples.some(x=>x.from===addr(0x300)&&x.target===addr(0x340)&&x.phase==="pointer-scan"));
        }else assert.equal(a.uniqueTargets,0,"roots not reached are not undispatched direct evidence");
    }
    console.log("PASS entry direct calls precede speculation; within pointer scan, emitted direct edges and undiscovered roots are distinct");
}finally{if(!keep)fs.rmSync(dir,{recursive:true,force:true});}
