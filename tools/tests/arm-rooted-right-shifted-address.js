"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync}=require("node:child_process"),{analyze}=require("../rooted-rom-cfg");
const B=0x08000000,root=path.resolve(__dirname,"../..");
const fixtures=[[0x150,4,3,3,false],[0x4a4,7,8,9,true]];
const modes=[
    ["lsr",1,29,0x80000000,4],["lsr-32",1,0,0xffffffff,0],
    ["asr",2,29,0x80000000,-4],["asr-positive-32",2,0,0x7fffffff,0],
    ["asr-negative-32",2,0,0x80000000,-1,"unaligned-derived-word"],
    ["unknown",1,29,0,0,"unknown-derived-word-base"],
    ["rrx",3,0,0x80000000,0,"unsupported-rooted-transfer"],
    ["ror",3,8,0x80000000,0,"unsupported-rooted-transfer"],
    ["variable-shift",2,29,0x80000000,0,"unsupported-rooted-transfer"]
];
const expected=0x829cd614;
function fixture([e,rn,rm,rd,sub],[name,mode,amount,input,shifted,reason]){
    const rom=Buffer.alloc(0x760,0xff),w=(p,n)=>rom.writeUInt32LE(n>>>0,p),
        branch=(p,to)=>0xea000000|(((to-p-8)>>2)&0xffffff),
        base=e+0xb0,slot=e+0xd0,producer=e+8,load=e+12,address=base+(sub?-shifted:shifted);
    w(0,branch(0,e));rom[0xb2]=0x96;
    w(e,0xe28f0000|(rn<<12)|(base-e-8)); // ADR rn,base
    w(e+4,name==="unknown"?0xe1a0000c|(rm<<12):0xe59f0000|(rm<<12)|(slot-e-12));
    w(slot,input);
    const shifter=name==="variable-shift"?0x10|(1<<8):amount<<7;
    w(producer,0xe0000000|(sub?0x00400000:0x00800000)|(rn<<16)|(rd<<12)|shifter|(mode<<5)|rm);
    w(load,0xe5906000|(rd<<16));w(e+16,branch(e+16,e+16));
    if(!reason)w(address,expected);
    const row=(key,...sites)=>({key,lines:sites.map(p=>" /* 0x"+p.toString(16)+": fixture */")});
    return {rom,entry:B+e,producer:B+producer,load:B+load,address:B+address,
        blocks:[row(B+e,...[0,4,8,12,16].map(i=>B+e+i))]};
}
function check(r,f,v){
    const reason=v[5],receipts=r.derivedWordReadExamples.filter(x=>x.key===f.load);
    if(reason){
        assert.deepEqual(receipts,[]);
        const site=reason==="unsupported-rooted-transfer"?f.producer:f.load;
        assert(r.unresolvedExamples.some(x=>x.key===site&&x.reason===reason),JSON.stringify(r));
    }else{
        assert.deepEqual(receipts,[{key:f.load,address:f.address,value:expected}]);
        assert.equal(r.unresolved,0);
    }
    assert.equal(r.linkedReturnEdges,0);assert.equal(r.admission,false);
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"arm-rooted-right-shift-"));
try{
    const tree=d=>Object.fromEntries(fs.readdirSync(d).sort().map(n=>[n,fs.readFileSync(path.join(d,n))]));
    for(const [i,s] of fixtures.entries())for(const v of modes){
        const f=fixture(s,v),flags={derivedWordLoads:true},p=path.join(tmp,i+"-"+v[0]),
            rom=p+".gba",audit=p+".json";fs.writeFileSync(rom,f.rom);
        check(analyze(f.rom,f.entry,f.blocks,flags),f,v);
        check(analyze(f.rom,f.entry,f.blocks,{...flags,sparseInventory:true}),f,v);
        const run=(d,extra)=>execFileSync(process.execPath,["tools/recompiler.js",rom,"128","--profile",
            "tools/profile-empty.json","--java-dir",d,"--no-cartridge",...extra],{cwd:root,stdio:"pipe"});
        run(p+"-audit",["--audit",audit,"--audit-rooted-rom-cfg","--audit-rooted-derived-loads"]);
        check(JSON.parse(fs.readFileSync(audit)).codeDiscovery.rootedRomCfg,f,v);
        run(p+"-plain",[]);assert.deepEqual(tree(p+"-audit"),tree(p+"-plain"));
    }
    console.log("ARM ADD/SUB right shifts: 18 CLI audits, byte-identical Java, #32 and unsupported/unknown controls");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
