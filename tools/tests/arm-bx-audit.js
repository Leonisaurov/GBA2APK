"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),a=require("node:assert/strict"),
    {execFileSync}=require("node:child_process");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-arm-bx-audit-")),tools=path.resolve(__dirname,".."),BASE=0x08000000;
function run(id,cap,words,at,halves){
    const rom=Buffer.alloc(0x800);
    rom.writeUInt32LE(0xea00002e,0);rom[0xb2]=0x96;
    words.forEach((v,i)=>rom.writeUInt32LE(v,0xc0+4*i));
    halves.forEach((v,i)=>rom.writeUInt16LE(v,at+2*i));
    const file=path.join(dir,id+".gba"),java=path.join(dir,id),out=java+".json";
    fs.writeFileSync(file,rom);
    execFileSync(process.execPath,[path.join(tools,"recompiler.js"),file,String(cap),"--profile",
        path.join(tools,"profile-empty.json"),"--no-cartridge","--java-dir",java,"--audit",out],{stdio:"pipe"});
    const emitted=fs.readdirSync(java).filter(n=>/^JavaBlock\d+\.java$/.test(n))
        .map(n=>fs.readFileSync(path.join(java,n),"utf8")).join("\n");
    return {cases:new Set([...emitted.matchAll(/case 0x([0-9a-f]+):/g)].map(m=>parseInt(m[1],16)-BASE)),
        routes:JSON.parse(fs.readFileSync(out,"utf8")).coverage.missingRoutes.examples};
}
try{
    const jump=[0xe28f0001,0xe12fff10],thumb=[0x2102,0x3103,0xe7fe];
    const j=run("jump",100,jump,0xc8,thumb);
    a.deepEqual([...j.cases].sort((x,y)=>x-y),[0xc0,0xc9,0xcd]);a.deepEqual(j.routes,[]);
    const cap=run("capped",1,jump,0xc8,thumb);
    a.deepEqual(cap.routes,[{from:BASE+0xc0,site:BASE+0xc4,target:BASE+0xc9,
        kind:"pc-derived",condition:14,reason:"budget-truncated"}]);
    for(const [id,arm,at,code,expected] of [
        ["link",[0xe28f0019,0xe1a0e00f,0xe12fff10,0xeafffffe],0xe0,[0x2102,0x4770],[0xcc,0xe1]],
        ["predicated",[0xe28f0019,0x112fff10,0xeafffffe],0xe0,[0x2102,0xe7fe],[0xc8,0xe1]],
        ["nonadjacent-link",[0xe28f0019,0xe2800004,0xe1a0e00f,0xe12fff10,0xeafffffe],0xe4,[0x2102,0x4770],[0xd0]]
    ]){
        const r=run(id,100,arm,at,code);
        for(const k of expected)a.ok(r.cases.has(k),id+": "+k.toString(16));
    }
    for(const [id,arm,targetKind] of [
        ["predicated-adr-cap",[0xe28f0019,0x112fff10,0xeafffffe],"pc-derived"],
        ["predicated-ldr-cap",[0xe59f0004,0x112fff10,0xeafffffe,0x080000e1],"rom-literal-target"]
    ]){
        const v=run(id,1,arm,0xe0,[0x2102,0xe7fe]);
        a.deepEqual(v.routes.filter(m=>m.site===BASE+0xc4).map(m=>[m.from-BASE,m.site-BASE,m.target-BASE,m.kind,m.condition,m.reason]).sort((x,y)=>x[2]-y[2]),[
            [0xc0,0xc4,0xc8,"predicated-fallthrough",0,"budget-truncated"],
            [0xc0,0xc4,0xe1,targetKind,1,"budget-truncated"]],id);
    }
    const uncertain=run("predicated-producer",1,[0x028f0019,0x112fff10,0xeafffffe],0xe0,[0x2102,0xe7fe]);
    a.ok(!uncertain.routes.some(m=>m.site===BASE+0xc4 &&
        (m.kind==="pc-derived"||m.kind==="rom-literal-target"||m.kind==="predicated-fallthrough")));
    const r=run("relative-bl",1,[0xeb000006,0xeafffffe,0,0,0,0,0,0,0xe12fff1e],0xe8,[]);
    a.deepEqual(r.routes.map(m=>[m.site-BASE,m.target-BASE,m.kind,m.condition,m.reason]),[
        [0xc0,0xe0,"encoded-target",14,"budget-truncated"],
        [0xc0,0xc4,"link-continuation",14,"budget-truncated"]]);
    console.log("PASS proved ARM BX edges, predicated fallthrough, links and audit budgets");
}finally{fs.rmSync(dir,{recursive:true,force:true});}
