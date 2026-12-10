"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {spawnSync}=require("node:child_process");
const {analyze}=require("../rooted-rom-cfg");

const base=0x08000000;
function fixture(relocation,variant){
    const rom=Buffer.alloc(4096),root=base+relocation,src=root+8,producer=root+16,bx=root+20,
        target=root+0x40,other=root+0x80,pool=root+0x100;
    const w=(addr,x)=>rom.writeUInt32LE(x>>>0,addr-base);
    const branch=(at,to,cond=14)=>w(at,(cond<<28)|0x0a000000|(((to-at-8)>>2)&0xffffff));
    const body=(key,...pc)=>({key,lines:pc.map(p=>" /* 0x"+p.toString(16)+": synthetic ARM instruction */")});
    branch(base,root);
    // Seed legal instruction sites through original branch bytes for a stock
    // CLI comparison, without injecting a profile or declaring data as code.
    branch(root,target,0); branch(root+4,other,4);
    const subtract=relocation===0x540,reg=subtract?8:5,dst=subtract?3:6;
    const initial=subtract?target+0x100:target-0x100;
    w(src,0xe59f0000|(reg<<12)|(pool-src-8));
    w(pool,initial);
    // Setup separate bypass destination, except when testing unknown input.
    const dist=other-(src+4+8);
    w(src+4,0xe28f0000|(dst<<12)|dist);
    if(variant==="unknown")w(src,0xe1a00000);
    // imm8=1, ROR #24, gives 0x100. Independent relocated variant subtracts.
    const c=variant==="predicated"?1:variant==="nv"?15:14;
    const op=(c<<28)|(subtract?0x02400000:0x02800000)|(reg<<16)|(dst<<12)|0xc01;
    w(producer,variant==="flags"?op|0x00100000:op);
    w(bx,0xe12fff10|dst);branch(target,target);branch(other,other);
    return {rom,root,producer,bx,target,other,blocks:[body(root,root,root+4,src,src+4,producer,bx),body(target,target),body(other,other)]};
}
function check(result,f,variant){
    const edges=result.indirectExamples.filter(x=>x.from===f.bx).map(x=>x.key).sort((a,b)=>a-b);
    assert.deepEqual(edges,variant==="always"?[f.target]:variant==="predicated"?[f.target,f.other]:[],JSON.stringify(result));
    if(variant==="unknown"||variant==="flags"||variant==="nv")
        assert(result.unresolvedExamples.some(x=>x.key===(variant==="unknown"?f.bx:f.producer)),JSON.stringify(result));
    assert.equal(result.linkedReturnEdges,0);
    assert.equal(result.admission,false);
}
// Computing the same number as LR is not an authenticated return edge.
for(const offset of [0x140,0x540]){
    const rom=Buffer.alloc(4096),root=base+offset,callee=root+0x40,xfer=callee+4;
    const w=(p,x)=>rom.writeUInt32LE(x>>>0,p-base);
    const branch=(p,t,link=false)=>w(p,(link?0xeb000000:0xea000000)|(((t-p-8)>>2)&0xffffff));
    const row=(key,...sites)=>({key,lines:sites.map(x=>" /* 0x"+x.toString(16)+": synthetic ARM instruction */")});
    branch(base,root);branch(root,callee,true);branch(root+4,root+4);
    w(callee,0xe28e6000); // ADD r6, LR, #0
    w(xfer,0xe12fff16); // BX r6
    const r=analyze(rom,root,[row(root,root),row(root+4,root+4),row(callee,callee,xfer)]);
    assert.deepEqual(r.indirectExamples.filter(x=>x.from===xfer),[{from:xfer,key:root+4,register:6}]);
    assert.equal(r.linkedReturnEdges,0);
    assert.equal(r.admission,false);
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-arithmetic-rooted-"));
try{
    fs.writeFileSync(path.join(tmp,"empty.json"),JSON.stringify({seeds:[],relocations:[]}));
    for(const offset of [0x140,0x540])for(const variant of ["always","predicated","unknown","flags","nv"]){
        const f=fixture(offset,variant);
        check(analyze(f.rom,f.root,f.blocks),f,variant);
        check(analyze(f.rom,f.root,f.blocks,{sparseInventory:true}),f,variant);
        if(variant!=="always"&&variant!=="predicated")continue;
        const dir=path.join(tmp,offset+"-"+variant);fs.mkdirSync(dir);
        const rom=path.join(dir,"fixture.gba");fs.writeFileSync(rom,f.rom);
        const run=(name,...args)=>{
            const p=spawnSync(process.execPath,[path.join(__dirname,"../recompiler.js"),rom,"96",
                "--no-cartridge","--profile",path.join(tmp,"empty.json"),"--java-dir",path.join(dir,name),
                "--audit",path.join(dir,name+".json"),...args],{encoding:"utf8"});
            assert.equal(p.status,0,p.stderr||p.stdout);
            return JSON.parse(fs.readFileSync(path.join(dir,name+".json")));
        };
        check(run("audited","--audit-rooted-rom-cfg").codeDiscovery.rootedRomCfg,f,variant);
        run("plain");
        function tree(d,sub=""){
            return Object.fromEntries(fs.readdirSync(path.join(d,sub),{withFileTypes:true}).flatMap(x=>{
                const basename=path.join(sub,x.name);
                return x.isDirectory()?Object.entries(tree(d,basename)):
                    [[basename,fs.readFileSync(path.join(d,basename))]];
            }));
        }
        assert.deepEqual(tree(path.join(dir,"audited")),tree(path.join(dir,"plain")));
    }
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
console.log("ARM immediate ADD/SUB pointer arithmetic: two relocated layouts, four stock CLI audits, eight negative/provenance controls; audit leaves Java unchanged");
