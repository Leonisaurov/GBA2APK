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
function checkLoad(execute, registers, dest, expectedAddress, expectedBacking, observed){
    const calls=[];
    execute(registers,{
        readProvedCartWord:(address, backing)=>{calls.push(["proved",address,backing]);return observed;},
        rw:address=>{calls.push(["plain",address]);return observed;}
    });
    assert.deepEqual(calls,expectedBacking===undefined
        ?[["plain",expectedAddress]]:[["proved",expectedAddress,expectedBacking]]);
    assert.equal(registers[dest],observed);
}
for(const [i,backing] of [9,4,13].entries()){
    const R=[];R[2]=addr+i*4;
    checkLoad(run,R,3,R[2]+16,backing,backing);
    // A runtime overlay may supersede the immutable backing. The emitter
    // must assign the helper's returned word, not the translated literal.
    checkLoad(run,R,3,R[2]+16,backing,0x76540000+i);
}
for(const [index,value] of [[-4,432],[12,543]]){
    const R=[];R[2]=addr+index;checkLoad(run,R,3,R[2]+16,undefined,value);
}
for(const [at,op] of [[p-74,0xdd1e],[p-76,0x2b03],[p-44,0x4b21],[p,0x6953]]){
    const x=Buffer.from(b);x.writeUInt16LE(op,at);assert.equal(prep(x).sites.get(site),undefined);
}
const second=0x580,secondPool=0x640;
seq(second-132,[0x681a,0x23af,0xb570,0x009b,0x58d3,0x0004,0xb088,0x2b00,0xd029,0x2b02,0xd934]);
seq(second-104,[0xa802,0xf000,0xf800]);
seq(second-4,[0x4a00|((secondPool-(second&~3))/4),0x009b,0x5899,0xe7c9]);
b.writeUInt32LE(addr+16,secondPool);
const use=new Function("R","g",prep(b).sites.get(0x08000000+second));
for(const [index,value] of [[4,4],[8,13]]){
    const R=[];R[2]=addr+16;R[3]=index;
    checkLoad(use,R,1,R[2]+index,value,value);
    checkLoad(use,R,1,R[2]+index,value,0x5a000000+index);
}
for(const [base,index] of [[addr+16,0],[addr+16,12],[addr+20,4]]){
    const R=[];R[2]=base;R[3]=index;checkLoad(use,R,1,base+index,undefined,-1);
}
const forged=Buffer.from(b);forged.writeUInt32LE(addr+28,secondPool);
assert.equal(prep(forged).sites.get(0x08000000+second),undefined);
console.log("PASS bounded delay selector and constructor reuse preserve proved-word address/backing and runtime value; unproved reads fall back");
