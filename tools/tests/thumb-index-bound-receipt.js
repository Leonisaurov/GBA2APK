"use strict";
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process");
const {inspect}=require("../thumb-index-bound-receipt.js");
const ROM=0x08000000;
function build(rel,variant="clean"){
    const b=Buffer.alloc(0x900);
    const [sel,ix,base,dst]=rel?[3,4,5,7]:[0,1,2,3];
    const h=(o,v)=>b.writeUInt16LE(v,rel+o),w=(o,v)=>b.writeUInt32LE(v,rel+o);
    const B=(o,t)=>h(o,0xe000|((t-o-4)>>1&2047));
    const C=(o,t,c)=>h(o,0xd000|c<<8|((t-o-4)>>1&255));
    const cmp=(o,r,n)=>h(o,0x2800|r<<8|n);
    const mov=(o,r,n)=>h(o,0x2000|r<<8|n);
    b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;
    b.writeUInt32LE(0xe59f7000,0xc0);b.writeUInt32LE(0xe12fff17,0xc4);
    b.writeUInt32LE(ROM+rel+0x141,0xc8);
    cmp(0x140,sel,1);
    C(0x142,0x1a0,8);
    cmp(0x144,6,0);C(0x146,0x150,0);
    mov(0x148,6,1);B(0x14a,0x170);
    if(variant==="unknown")h(0x150,0x4708);
    else mov(0x150,variant==="preserving"?6:sel,31);
    B(0x152,variant==="bypass"||variant==="preserving"?0x174:
        variant==="span-interior"?0x176:variant==="guard-interior"?0x172:0x170);
    cmp(0x170,sel,1);C(0x172,0x1a0,variant==="signed"?12:8);
    h(rel?0x176:0x174,0x0080|sel<<3|ix);
    const off=rel?0x174:0x176;
    h(off,0x4800|base<<8|(0x1b0-((off+4)&~3))>>2);
    h(0x178,0x5800|ix<<6|base<<3|dst);h(0x17a,0x4687|dst<<3);
    mov(0x180,6,11);B(0x182,0x1a0);
    mov(0x190,6,12);B(0x192,0x1a0);
    B(0x1a0,0x1a0);
    w(0x1b0,ROM+rel+0x1c0);
    w(0x1c0,ROM+rel+0x180);w(0x1c4,ROM+rel+0x190);
    const at=o=>ROM+rel+o;
    return {b,site:at(0x178),cfg:{start:at(0x140),end:at(0x1a2),
        roots:[at(0x140)],entry:at(0x174),selector:sel,limit:2}};
}
const variants={clean:true,preserving:true,bypass:"unchecked-transfer",signed:"unchecked-transfer",
    "span-interior":"interior-entry","guard-interior":"overlapping-decode",unknown:"unsupported-opcode"};
const work=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-bound-"));
try{
    for(const rel of [0,0x180]){
        for(const [variant,expected] of Object.entries(variants)){
            const f=build(rel,variant), result=inspect(f.b,f.cfg);
            assert.equal(result.admitted,false);
            if(expected===true)assert.equal(result.ok,true,variant+":"+result.reason);
            else assert.deepEqual(result,{ok:false,admitted:false,reason:expected},variant);
            if(!["clean","bypass"].includes(variant))continue;
            const dir=fs.mkdtempSync(path.join(work,"build-"));
            const input=path.join(dir,"fixture.gba"), report=path.join(dir,"audit.json");
            fs.writeFileSync(input,f.b);
            execFileSync(process.execPath,[path.join(__dirname,"../recompiler.js"),input,"256","--java-dir",dir,
                "--audit",report,"--no-cartridge","--profile",path.join(__dirname,"../profile-empty.json")],
                {cwd:dir,stdio:"pipe"});
            fs.unlinkSync(input);
            const a=JSON.parse(fs.readFileSync(report,"utf8"));
            const candidates=a.typedThumbSwitchRoutes?.examples?.filter(r=>r.site===f.site);
            assert.equal(candidates?.length,1,variant);
            assert.deepEqual(candidates[0].targets,[0x180,0x190].map(v=>({key:(ROM+rel+v)|1,emitted:true})));
        }
        const f=build(rel);
        f.cfg.roots.push(f.cfg.entry);
        assert.equal(inspect(f.b,f.cfg).reason,"unchecked-transfer");
    }
}finally{fs.rmSync(work,{recursive:true,force:true});}
console.log("Thumb bounded selector: four accepted closed paths, twelve guarded refusals, four independently observed AOT candidates (two lack a root bound)");
