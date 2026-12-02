"use strict";
const assert=require("node:assert/strict"),prep=require("../thumb-enum-tables").prepare;
const b=Buffer.alloc(0x800),p=0x300,addr=0x08000700,pool=p+0x50;
const seq=(q,ops)=>ops.forEach((x,i)=>b.writeUInt16LE(x,q+2*i));
const lit=0x4a00|((pool-((p-8+4)&~3))/4);
seq(p-84,[0x6819,0x23af,0x009b,0x58cb,0x2b02,0xd91e]);
seq(p-48,[0x011a,0x1ad2,0x4c21,0x0113,0x1a9b,0x6b22,0x3201,0x6322,0x011b]);
seq(p-10,[0x20b0,lit,0x009b,0x18d2,0x0080,0x6913,0x5809]);
b.writeUInt32LE(addr,pool);
[9,4,13].forEach((x,i)=>b.writeUInt32LE(x,0x710+4*i));
const site=0x08000000+p,code=prep(b).sites.get(site);
assert(code);
const run=new Function("R","g",code);
for(let i=0;i<3;i++){const R=[];R[2]=addr+i*4;run(R,{rw:()=>{throw Error("explicit path made cart request");}});assert.equal(R[3],[9,4,13][i]);}
const R=[];R[2]=addr+12;run(R,{rw:a=>{assert.equal(a,addr+28);return 543;}});assert.equal(R[3],543);
for(const [at,op] of [[p-74,0xdd1e],[p-76,0x2b03],[p-44,0x4b21],[p,0x6953]]){
    const x=Buffer.from(b);x.writeUInt16LE(op,at);assert.equal(prep(x).sites.get(site),undefined);
}
console.log("PASS relocated bounded delay enumeration; rejects signed guard and altered consumer");
