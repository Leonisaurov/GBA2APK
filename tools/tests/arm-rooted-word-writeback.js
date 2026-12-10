"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),{analyze}=require("../rooted-rom-cfg");
const B=0x08000000,root=path.resolve(__dirname,"../..");
const layouts=[[0x140,0x2a0,4,7,2],[0x480,0x330,10,3,5]];
const cases=["pre-add","post-sub","shifted-post","predicated-post","unknown-index-post","overlap","ldrt","pc-dst"];
function fixture([p,slot,rn,rd,rm],kind){
    const rom=Buffer.alloc(0x800,0xff),q=slot+0x30,a=p+0x40,b=p+0x48,
        reg=kind==="shifted-post"||kind==="unknown-index-post",
        pre=kind==="pre-add"||kind==="overlap"||kind==="pc-dst",
        up=kind!=="post-sub",pred=kind==="predicated-post",unknown=kind==="unknown-index-post",
        delta=up?8:-8,read=pre?slot+delta:slot, load=p+8, jump=p+12,
        w=(p,n)=>rom.writeUInt32LE(n>>>0,p),br=(p,to)=>w(p,0xea000000|(((to-p-8)>>2)&0xffffff)),
        lit=(p,r,at)=>w(p,(at>=p+8?0xe59f0000:0xe51f0000)|(r<<12)|Math.abs(at-p-8)),
        row=(p,...offsets)=>({key:B+p,lines:offsets.map(o=>" /* 0x"+(B+o).toString(16)+": fixture */")});
    br(0,p);rom[0xb2]=0x96;
    lit(p,rn,q);w(q,B+slot);
    if(unknown)w(p+4,0xe1a0000c|(rm<<12)); // no input facts for R12
    else {lit(p+4,rm,q+4);w(q+4,2);}
    w(load,((pred?1:14)<<28)|0x04100000|(up?0x00800000:0)|
        (pre?0x01200000:kind==="ldrt"?0x00200000:0)|
        (rn<<16)|((kind==="overlap"?rn:kind==="pc-dst"?15:rd)<<12)|
        (reg?0x02000100|rm:8));
    // An independent second load observes the incoming base, not the
    // first load's destination. Odd data must still select aligned ARM.
    w(jump,0xe590f000|(rn<<16));
    w(slot,(B+a)|3);w(slot+delta,(B+b)|3);br(a,a);br(b,b);
    return {rom,entry:B+p,blocks:[row(p,p,p+4,load,jump),row(a,a),row(b,b)],
        load:B+load,jump:B+jump,read:B+read,a:B+a,b:B+b,unknown,pred,
        forbidden:["overlap","ldrt","pc-dst"].includes(kind),expected:((B+(pre?b:a))|3)>>>0};
}
function check(r,f,stockInventory=false){
    const words=r.derivedWordReadExamples.filter(x=>x.key===f.load),
        targets=r.indirectExamples.filter(x=>x.from===f.jump).map(x=>x.key).sort((a,b)=>a-b);
    assert.equal(r.admission,false);assert.equal(r.linkedReturnEdges,0);
    if(f.forbidden){
        assert.deepEqual(words,[]);assert.deepEqual(targets,[]);
        assert(r.unresolvedExamples.some(x=>x.key===f.load&&x.reason==="unsupported-rooted-transfer"));
    }else{
        assert.deepEqual(words,[{key:f.load,address:f.read,value:f.expected}]);
        assert.deepEqual(targets,f.unknown?[]:f.pred?[f.a,f.b]:[f.b]);
        const frontier=r.unresolvedExamples.filter(x=>x.reason==="missing-decoded-entry");
        assert.deepEqual(frontier.map(x=>x.key).sort((a,b)=>a-b),stockInventory?targets:[]);
        assert.equal(r.unresolved,frontier.length+Number(f.unknown),JSON.stringify(r));
        if(f.unknown)assert(r.unresolvedExamples.some(x=>x.key===f.jump&&x.reason==="unknown-derived-word-base"));
    }
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-writeback-"));
const opts={derivedWordLoads:true};
function cli(cart,out,extra=[]){
    execFileSync(process.execPath,["tools/recompiler.js",cart,"112","--profile","tools/profile-empty.json",
        "--java-dir",out,"--no-cartridge",...extra],{cwd:root,stdio:"pipe"});
}
const tree=d=>Object.fromEntries(fs.readdirSync(d).sort().map(n=>[n,fs.readFileSync(path.join(d,n))]));
let count=0;
try{
    for(const [i,layout] of layouts.entries())for(const kind of cases){
        const f=fixture(layout,kind);check(analyze(f.rom,f.entry,f.blocks,opts),f);
        check(analyze(f.rom,f.entry,f.blocks,{...opts,sparseInventory:true}),f);
        const sub=path.join(tmp,i+"-"+kind);fs.mkdirSync(sub);
        const cart=path.join(sub,"synthetic.gba"),report=path.join(sub,"audit.json"),
            audited=path.join(sub,"audited"),plain=path.join(sub,"plain");
        fs.writeFileSync(cart,f.rom);
        cli(cart,audited,["--audit",report,"--audit-rooted-rom-cfg","--audit-rooted-derived-loads"]);
        check(JSON.parse(fs.readFileSync(report)).codeDiscovery.rootedRomCfg,f,true);
        cli(cart,plain);assert.deepEqual(tree(audited),tree(plain));
        fs.rmSync(sub,{recursive:true,force:true});count++;
    }
    console.log(`ARM word writeback: ${count} CLI audits, unchanged detached Java; two relocations and register layouts`);
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
