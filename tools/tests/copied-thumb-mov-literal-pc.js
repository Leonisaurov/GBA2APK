"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit");
for(const [src,dst,reg,offset,tag] of [[0x440,0x03000400,2,18,0],[0x702,0x02001406,5,16,1]]){
    const b=Buffer.alloc(0x1000),h=(off,x)=>b.writeUInt16LE(x,src+off),
        pool=(((src+4)&~3)+28)-src,addr=dst+offset,op=0x4687|reg<<3,
        bank={source:0x08000000+src,dest:dst,bytes:40,entryPoints:[dst|1]};
    h(0,0x4807|reg<<8);h(2,op);h(offset,0x4770);
    b.writeUInt32LE(addr|tag,src+pool);
    const a=classify(b,bank,true);
    assert.deepEqual(a.findings,[]);
    assert.deepEqual(a.stateChanges,[]);
    assert.deepEqual(a.entries,[dst|1,addr|1]);
    assert.deepEqual(a.guardedCalls,[{offset:2,reg,targets:[addr,addr|1]}]);
    for(const val of [dst+pool,0x08000000+src+offset,dst+40]){
        const c=Buffer.from(b);c.writeUInt32LE(val>>>0,src+pool);
        assert(classify(c,bank).findings.length);
    }
    const noProducer=Buffer.from(b);noProducer.writeUInt16LE(0x46c0,src);
    assert(classify(noProducer,bank).findings.length);
    for(const entryPoints of [[dst|1,dst+3],[dst+3,dst|1]])
        assert(classify(b,{...bank,entryPoints}).findings.length);
    assert(classify(b,{...bank,dest:dst+2,entryPoints:[dst+3]}).findings.length);
}
console.log("PASS copied Thumb literal MOV PC: even/odd pointers, two phases, fourteen refusals");
