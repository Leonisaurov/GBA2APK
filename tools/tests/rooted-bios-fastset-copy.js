"use strict";
const assert=require("node:assert/strict");
const {analyze}=require("../rooted-bios-fastset-copy");
const ROM=0x08000000;

function fixture(offset,thumb,words,order){
    const rom=Buffer.alloc(0x1000,0xff),root=0x180+offset,site0=thumb?root+0x30+(offset?2:0):root;
    const width=thumb?2:4,pool=root+0x80,romSource=root+0xf0;
    const target=offset?0x03000080:0x0200002c,site=site0+3*width,fall=site+width;
    const w=(a,b)=>rom.writeUInt32LE(b>>>0,a),h=(a,b)=>rom.writeUInt16LE(b,a);
    const armBranch=(a,b,cond=14)=>w(a,cond<<28|0x0a000000|((b-a-8)>>2&0xffffff));
    const thumbBranch=(a,b)=>h(a,0xe000|((b-a-4)>>1&0x7ff));
    armBranch(0,root);
    if(thumb){
        w(root,0xe59f3000);w(root+4,0xe12fff13);w(root+8,ROM+site0+1);
    }
    [ROM+romSource,target,words].forEach((x,i)=>w(pool+4*i,x));
    order.forEach((reg,i)=>{
        const a=site0+i*width,addr=pool+reg*4;
        if(thumb)h(a,reg===2&&offset?0x2200|words:0x4800|(reg<<8)|((addr-((a+4)&~3))/4));
        else w(a,0xe59f0000|(reg<<12)|(addr-a-8));
    });
    if(thumb){h(site,0xdf0c);thumbBranch(fall,fall);}
    else{w(site,0xef0c0000);armBranch(fall,fall);}
    const data=Array.from({length:words},(_,i)=>(0x51ab2189^Math.imul(0xab157283,i+1))>>>0);
    data.forEach((v,i)=>w(romSource+4*i,v));
    return {rom,root,site0,site,fall,pool,romSource,target,data,h,w,armBranch,thumbBranch};
}

let positive=0,refusals=0;
for(const thumb of [false,true])for(const offset of [0,0x300])for(const words of [8,16]){
    const make=()=>fixture(offset,thumb,words,offset?[2,0,1]:[0,1,2]);
    const x=make(),want={site:ROM+x.site+Number(thumb),source:ROM+x.romSource,destination:x.target,words,control:words,data:x.data};
    assert.deepEqual(analyze(x.rom),{status:"proved",reason:null,copies:[want]});positive++;
    const deny=(reason,modify)=>{
        const f=make();modify(f);
        assert.deepEqual(analyze(f.rom),{status:"indeterminate",reason,copies:[]});refusals++;
    };
    deny("source-code-or-literal",f=>f.w(f.pool,ROM+f.site0&~3));
    deny("source-code-or-literal",f=>f.w(f.pool,ROM+f.pool));
    deny("copy-source",f=>f.w(f.pool,ROM+0x0fc));
    deny("copy-destination",f=>f.w(f.pool+4,offset?0x03007ff8:0x0203fff8));
    deny(thumb?"unsupported-thumb-flow":"unknown-bx-target",
        f=>thumb?f.h(f.fall,0x4700):f.w(f.fall,0xe12fff10));
    if(!thumb||!offset)deny("copy-control",f=>f.w(f.pool+8,words+1));
    if(!thumb){
        // The false predicate on an argument producer cannot inherit its
        // write. The valid taken execution does not grant the missing route.
        deny("unknown-copy-arguments",f=>f.w(f.site0, f.rom.readUInt32LE(f.site0)&0x1fffffff));
        // An independently reached interval counts as code, however much
        // it resembles payload. This vetoes an entire otherwise valid span.
        deny("source-code-or-literal",f=>{
            f.armBranch(f.fall,f.romSource,1);f.armBranch(f.fall+4,f.fall+4);
            f.armBranch(f.romSource,f.romSource);
        });
    }
}
console.log(`Rooted ordinary CpuFastSet copy: ${positive} ARM/Thumb relocated ownership plans and ${refusals} conservative refusals`);
