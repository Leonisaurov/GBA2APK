"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const {analyze}=require("../rooted-rom-cfg");
function files(dir,sub=""){
    return fs.readdirSync(path.join(dir,sub),{withFileTypes:true}).flatMap(entry=>{
        const p=path.join(sub,entry.name);
        return entry.isDirectory()?files(dir,p):[p];
    }).sort();
}

const BOOT=0x08000000;
const stamp=p=>"  /* 0x"+p.toString(16)+": independent fixture */";
function fixture(offset,{branch="conditional",negativePool=false}={}){
    const rom=Buffer.alloc(0x1000),base=BOOT+offset,a=p=>base+p;
    const root=a(0x100),bx=root+4,pool=a(negativePool?0xe0:0x180),thumb=a(0x200),
        taken=a(0x212),resume=thumb+6,callee=a(0x240),data=a(0x260);
    const h=(p,v)=>rom.writeUInt16LE(v,p-BOOT),w=(p,v)=>rom.writeUInt32LE(v>>>0,p-BOOT);
    const armB=(p,to,cond=14,link=false)=>w(p,(cond<<28)|0xa000000|(link?0x1000000:0)|((to-p-8)>>2&0xffffff));
    const thumbB=(p,to)=>h(p,0xe000|((to-p-4)>>1&0x7ff));
    const thumbBL=(p,to)=>{
        const d=to-p-4;h(p,0xf000|(d>>12&0x7ff));h(p+2,0xf800|(d>>1&0x7ff));
    };
    const thumbBCC=(p,to)=>h(p,0xd100|((to-p-4)>>1&0xff));
    const row=(p,t,body,more={})=>({key:p+Number(t),lines:body.map(stamp),...more});
    armB(BOOT,root);
    const reg=negativePool?8:3;
    w(root,(negativePool?0xe51f0000:0xe59f0000)|(reg<<12)|Math.abs(pool-root-8));
    w(bx,0xe12fff10|reg);w(pool,thumb|1);
    if(branch==="conditional")thumbBCC(thumb,taken);
    if(branch==="unconditional")thumbB(thumb,taken);
    if(branch==="opaque")h(thumb,0x4700);
    if(branch==="suffix")thumbB(thumb,thumb+4);
    if(branch==="missing")thumbB(thumb,a(0x230));
    thumbBL(thumb+2,callee);
    // Deliberately unsupported continuation must not be trusted.
    h(resume,0x4770);
    thumbB(taken,taken);thumbB(callee,callee);thumbB(data,data);
    const blocks=[row(root,false,[root,bx]),row(thumb,true,[thumb,thumb+2,resume]),
        row(taken,true,[taken]),row(callee,true,[callee]),
        row(data,true,[data],{auditRoot:"pointer-scan"}),
        row(thumb+4,true,[thumb+4]),row(data+4,true,[data+4],{aliasOf:taken|1})];
    return {rom,blocks,root,bx,pool,thumb,taken,resume,callee,data,h,w,armB,thumbBCC,thumbB,row};
}
const rooted=(r,key)=>r.rootedExamples.some(e=>e.key===key);
const unresolved=(r,key,reason)=>r.unresolvedExamples.some(e=>e.key===key&&e.reason===reason);
for(const offset of [0,0x440]){
    const x=fixture(offset,{negativePool:offset!==0});
    const r=analyze(x.rom,x.root,x.blocks);
    assert.equal(r.status,"indeterminate");
    assert.equal(r.rootedSites,6);
    assert.equal(r.decodedSites,7);
    assert.equal(r.returnCandidates,1);
    assert(rooted(r,x.taken|1)&&rooted(r,x.callee|1));
    assert(!rooted(r,x.resume|1)&&!rooted(r,x.data|1));
    assert(unresolved(r,x.resume|1,"unproved-call-continuation"));
    assert.equal(r.admission,false);
    assert.equal(r.literalWords,1);
    const tail=fixture(offset,{branch:"unconditional"});
    const closed=analyze(tail.rom,tail.root,tail.blocks);
    assert.equal(closed.status,"closed-within-model");
    assert.equal(closed.rootedSites,4);
    assert(!rooted(closed,tail.callee|1));
    const gaps={opaque:["unsupported-rooted-transfer",0],suffix:["missing-decoded-entry",4],missing:["missing-decoded-entry",0x30]};
    for(const [branch,[reason,delta]] of Object.entries(gaps)){
        const f=fixture(offset,{branch}),r=analyze(f.rom,f.root,f.blocks);
        assert.equal(r.status,"indeterminate");
        assert(unresolved(r,(f.thumb+delta)|1,reason));
        assert(!rooted(r,f.callee|1));
    }
    assert.equal(analyze(x.rom,x.root+4,x.blocks).reason,"header-root");
    assert.equal(analyze(x.rom,x.root,Array(32769).fill(x.blocks[0])).reason,"inventory-budget");

    // Independent entry to the veneer BX never inherits its literal.
    const alternate=fixture(offset);
    alternate.armB(alternate.root,alternate.bx);
    const a=analyze(alternate.rom,alternate.root,alternate.blocks);
    assert(unresolved(a,alternate.bx,"unsupported-rooted-transfer"));
    assert(!rooted(a,alternate.thumb|1));

    // Predicated ARM BL has a concrete false edge as well as a call
    // hypothesis. Its existing opaque fallthrough must stay unresolved.
    const p=fixture(offset);
    p.armB(p.root,p.root+0x40,1,true);
    p.armB(p.root+0x40,p.root+0x40);
    p.blocks.push(p.row(p.root+0x40,false,[p.root+0x40]));
    const q=analyze(p.rom,p.root,p.blocks);
    assert(rooted(q,p.bx));
    assert(unresolved(q,p.bx,"unsupported-rooted-transfer"));
    assert.equal(q.returnCandidates,1);
    assert(!unresolved(q,p.bx,"unproved-call-continuation"));
}
const root=fs.mkdtempSync(path.join(os.tmpdir(),"rooted-rom-cfg-"));
try{
    for(const offset of [0,0x440]){
        const profile=path.join(root,"empty.json");
        fs.writeFileSync(profile,JSON.stringify({seeds:[],relocations:[]}));
        const f=fixture(offset),rom=path.join(root,"case"+offset+".gba"),dir=path.join(root,"java"+offset),
            audit=path.join(root,"audit"+offset+".json");
        fs.writeFileSync(rom,f.rom);
        const run=(dest,report,...flags)=>spawnSync(process.execPath,[path.join(__dirname,"..","recompiler.js"),rom,"96",
            "--java-dir",dest,"--no-cartridge","--profile",profile,"--audit",report,...flags],{encoding:"utf8"});
        const result=run(dir,audit,"--audit-rooted-rom-cfg");
        assert.equal(result.status,0,result.stderr);
        const r=JSON.parse(fs.readFileSync(audit,"utf8")).codeDiscovery.rootedRomCfg;
        assert(rooted(r,f.root)&&rooted(r,f.bx)&&rooted(r,f.thumb|1));
        assert(!rooted(r,f.data|1));assert.equal(r.admission,false);
        assert.equal(r.returnCandidates,1);
        assert(unresolved(r,f.resume|1,"unproved-call-continuation"));
        const plain=dir+"-plain",plainAudit=audit+"-plain",base=run(plain,plainAudit);
        assert.equal(base.status,0,base.stderr);
        assert.equal(JSON.parse(fs.readFileSync(plainAudit,"utf8")).codeDiscovery.rootedRomCfg,undefined);
        assert.deepEqual(files(dir),files(plain));
        for(const file of files(dir))
            assert.deepEqual(fs.readFileSync(path.join(dir,file)),fs.readFileSync(path.join(plain,file)),file);
    }
}finally{fs.rmSync(root,{recursive:true,force:true});}
console.log("Rooted ROM CFG: 2 relocations, 2 stock CLI audits, interior edges, open call hypotheses, and unsupported/missing/alias/suffix controls");
