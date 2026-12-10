"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),{analyze}=require("../rooted-rom-cfg");
const B=0x8000000,root=path.resolve(__dirname,"../.."),opts={derivedWordLoads:true};
const cases=["pre-ldrh","post-ldrsh","pred-post-ldrsb","post-ldrb","unknown-post","odd-half",
    "overlap","invalid-post","reserved-register","noncanonical","thumb-ldrh","thumb-ldrsh","thumb-ldrsb","thumb-ldrb","thumb-reg-ldrh","thumb-reg-ldrb"];
const tmp=fs.mkdtempSync(path.join(process.env.TEST_TMPDIR||"/tmp","rooted-scalar-"));
function run([p,base,rn,rd,rm],kind,sub){
    const rom=Buffer.alloc(0x800,0xff),a=p+0x40,b=p+0x48,thumb=kind.startsWith("thumb"),
        load=p+8,jump=p+12,pool=p+0x50,sample=0x84ff,
        row=(p,key,...ps)=>({key:B+p+key,lines:ps.map(o=>" /* 0x"+(B+o).toString(16)+": fixture */")}),
        w=(p,n)=>rom.writeUInt32LE(n>>>0,p),h=(p,n)=>rom.writeUInt16LE(n,p),
        br=(p,to)=>w(p,0xea000000|(((to-p-8)>>2)&0xffffff));
    let at=base,bytes=2,sign=false,readKey=B+load,expect=true,expectedTargets=[];
    const targetBase=kind==="noncanonical"?0x02000000:B+base;
    const t=kind.split("-").at(-1);
    const lit=(p,r,q)=>w(p,0xe59f0000|(r<<12)|(q-p-8));
    br(0,p);rom[0xb2]=0x96;br(a,a);br(b,b);
    let blocks;
    if(thumb){
        const q=p+0x22,op={ldrh:0x8800|(2<<6),ldrsh:0x5e00|(rm<<6),
            ldrsb:0x5600|(rm<<6),ldrb:0x7800|(4<<6)}[t];
        const encoding=kind.includes("-reg-")?(t==="ldrh"?0x5a00:0x5c00)|(rm<<6):op;
        lit(p,0,pool);w(pool,(B+q)|1);w(p+4,0xe12fff10);
        h(q,0x4800|(rn<<8)|((pool+4-((q+4)&~3))/4));w(pool+4,targetBase);
        h(q+2,0x2000|(rm<<8)|4);h(q+4,encoding|(rn<<3)|rd);h(q+6,0xe7fe);
        at=base+4;sign=t==="ldrsb"||t==="ldrsh";bytes=t==="ldrsb"||t==="ldrb"?1:2;readKey=(B+q+4)|1;
        blocks=[row(p,0,p,p+4),row(q,1,q,q+2,q+4,q+6)];
    }else{
        lit(p,rn,pool);w(pool,targetBase);
        if(kind==="unknown-post")w(p+4,0xe1a0000c|(rm<<12));
        else {lit(p+4,rm,pool+4);w(pool+4,0x24);}
        const pre=kind==="pre-ldrh"||kind==="odd-half"||kind==="overlap"||kind==="noncanonical",
            reg=kind==="post-ldrsh"||kind==="unknown-post"||kind==="reserved-register",
            pred=kind==="pred-post-ldrsb",byte=kind==="post-ldrb";
        sign=kind==="post-ldrsh"||pred;bytes=byte||pred?1:2;
        const offset=kind==="odd-half"?0x25:0x24;
        const shape=byte?0x04500000:0x00100090|(sign?0x40:0)|(bytes===2?0x20:0)|
            (reg?(kind==="reserved-register"?0x100:0)|rm:0x00400000|((offset&0xf0)<<4));
        w(load,((pred?1:14)<<28)|shape|0x00800000|(pre?0x01000000:0)|
            ((pre||kind==="invalid-post")?0x00200000:0)|(rn<<16)|
            ((kind==="overlap"?rn:rd)<<12)|(byte?offset:reg?0:offset&15));
        w(jump,0xe590f000|(rn<<16));w(base,kind==="post-ldrsh"?0x8384:B+a);w(base+0x24,B+b);
        at=pre?base+offset:base;
        expect=!["odd-half","overlap","invalid-post","reserved-register","noncanonical"].includes(kind);
        // Keep the second word load's target and use its low data bits as the
        // first access's payload, to test true pre/post base provenance.
        expectedTargets=pred?[B+a,B+b]:expect&&kind!=="unknown-post"?[B+b]:[];
        blocks=[row(p,0,p,p+4,load,jump),row(a,0,a),row(b,0,b)];
    }
    if(thumb)h(at,sample);
    const raw=bytes===2?rom.readUInt16LE(at):rom[at],shift=32-bytes*8,
        reads=expect?[{key:readKey,address:B+at,width:bytes,signed:sign,value:sign?(raw<<shift>>shift)>>>0:raw}]:[];
    function check(report,targets){
        assert.equal(report.admission,false);
        assert.deepEqual(report.derivedScalarReadExamples,reads,kind);
        if(targets)assert.deepEqual(report.indirectExamples.filter(x=>x.from===B+jump).map(x=>x.key).sort((a,b)=>a-b),
            expectedTargets,kind);
    }
    check(analyze(rom,B+p,blocks,opts),!thumb);
    check(analyze(rom,B+p,blocks,{...opts,sparseInventory:true}),!thumb);
    const cart=path.join(sub,"s.gba"),report=path.join(sub,"r.json"),on=path.join(sub,"on"),off=path.join(sub,"off");
    fs.writeFileSync(cart,rom);
    for(const [dir,flags] of [[on,["--audit",report,"--audit-rooted-rom-cfg","--audit-rooted-derived-loads"]],[off,[]]])
        execFileSync(process.execPath,["tools/recompiler.js",cart,"112","--profile","tools/profile-empty.json",
            "--java-dir",dir,"--no-cartridge",...flags],{cwd:root,stdio:"pipe"});
    // The stock emitted-inventory gate can refuse reserved encodings before
    // the analyzer sees them; the CLI still must not invent scalar facts.
    check(JSON.parse(fs.readFileSync(report)).codeDiscovery.rootedRomCfg, false);
    const tree=d=>Object.fromEntries(fs.readdirSync(d).sort().map(n=>[n,fs.readFileSync(path.join(d,n))]));
    assert.deepEqual(tree(on),tree(off));
}
try{
    for(const layout of [[0x140,0x2a0,4,7,2],[0x484,0x330,6,3,5]])for(const kind of cases){
        const sub=fs.mkdtempSync(path.join(tmp,"case-"));
        run(layout,kind,sub);fs.rmSync(sub,{recursive:true,force:true});
    }
    console.log("Rooted ARM/Thumb scalar loads: 32 public CLI audits, sparse/dense controls, unchanged Java.");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
