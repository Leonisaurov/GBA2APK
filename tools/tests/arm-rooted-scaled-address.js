"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{analyze}=require("../rooted-rom-cfg");
const B=0x08000000,root=path.resolve(__dirname,"../..");
const layouts=[[0x160,15,3,3,2],[0x424,4,6,9,3]];
const variants=["known","predicated","unknown-index","rrx","rs","pc-index"];
function fixture([e,rn,rm,rd,shift],v){
    const rom=Buffer.alloc(0x760,0xff),w=(p,n)=>rom.writeUInt32LE(n>>>0,p),
        branch=(p,to)=>0xea000000|(((to-p-8)>>2)&0xffffff),
        load=e+12,producer=e+8,base=rn===15?producer+8:e+0x100,sub=rn!==15;
    w(0,branch(0,e));rom[0xb2]=0x96;
    w(e,rn===15?0xe1a00000:0xe28f0000|(rn<<12)|(base-e-8));
    w(e+4,v==="unknown-index"?0xe1a0000c|(rm<<12):0xe3a00003|(rm<<12));
    const shifter=v==="rrx"?0x60:v==="rs"?0x210:shift<<7,src=v==="pc-index"?15:rm,
        word=(v==="predicated"?0x10000000:0xe0000000)|(sub?0x00400000:0x00800000)|
            (rn<<16)|(rd<<12)|shifter|src;
    w(producer,word);w(load,0xe5907000|(rd<<16));w(e+16,branch(e+16,e+16));
    const addr=base+(sub?-1:1)*(3<<shift),value=(0x94abd312+(3<<shift))>>>0;w(addr,value);
    return {rom,root:B+e,load:B+load,producer:B+producer,address:B+addr,value,rd,
        blocks:[{key:B+e,lines:[0,4,8,12,16].map(i=>" /* 0x"+(B+e+i).toString(16)+": fixture */")}]};
}
function check(r,f,v){
    const reads=r.derivedWordReadExamples.filter(x=>x.key===f.load),known=v==="known"||v==="predicated";
    assert.deepEqual(reads,known?[{key:f.load,address:f.address,value:f.value}]:[]);
    if(v==="predicated"&&f.rd===3){
        // Fallthrough aliases the original index r3=3, not the computed pointer.
        assert(r.unresolvedExamples.some(x=>x.key===f.load&&x.reason==="noncanonical-derived-word"));
    }else if(v==="predicated"||v==="unknown-index"){
        assert(r.unresolvedExamples.some(x=>x.key===f.load&&x.reason==="unknown-derived-word-base"));
    }else if(!known){
        assert(r.unresolvedExamples.some(x=>x.key===f.producer&&x.reason==="unsupported-rooted-transfer"));
    }else assert.equal(r.unresolved,0);
    assert.equal(r.linkedReturnEdges,0);assert.equal(r.admission,false);
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-rooted-scaled-address-"));
try{
    const tree=d=>Object.fromEntries(fs.readdirSync(d).sort().map(n=>[n,fs.readFileSync(path.join(d,n))]));
    for(const [i,s] of layouts.entries())for(const v of variants){
        const f=fixture(s,v),options={derivedWordLoads:true};
        check(analyze(f.rom,f.root,f.blocks,options),f,v);
        check(analyze(f.rom,f.root,f.blocks,{...options,sparseInventory:true}),f,v);
        const p=path.join(tmp,i+"-"+v),rom=p+".gba",audit=p+".json";fs.writeFileSync(rom,f.rom);
        const run=(d,extra)=>execFileSync(process.execPath,["tools/recompiler.js",rom,"128","--profile",
            "tools/profile-empty.json","--java-dir",d,"--no-cartridge",...extra],{cwd:root,stdio:"pipe"});
        run(p+"-audit",["--audit",audit,"--audit-rooted-rom-cfg","--audit-rooted-derived-loads"]);
        check(JSON.parse(fs.readFileSync(audit)).codeDiscovery.rootedRomCfg,f,v);
        run(p+"-plain",[]);
        assert.deepEqual(tree(p+"-audit"),tree(p+"-plain"));
    }
    console.log("ARM scaled ADD/SUB rooted address: 12 CLI audits, unchanged Java; relocations and flags/unknown controls");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
