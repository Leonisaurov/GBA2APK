"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit");
for(const [src,dst,reg] of [[0x440,0x03000680,1],[0x782,0x02001906,11]]){
    const b=Buffer.alloc(0x1000),h=(off,v)=>b.writeUInt16LE(v,src+off),
        move=0x4670|(reg&7)|((reg&8)<<4),bx=0x4700|reg<<3,
        bank={source:0x08000000+src,dest:dst,bytes:16,entryPoints:[dst|1]};
    h(0,move);h(2,bx);h(4,0x46a7);
    const got=classify(b,bank,true);
    assert.deepEqual(got.findings,[]);
    assert.deepEqual(got.unresolved,[]);
    assert.deepEqual(got.entries,[dst|1],"never seed a synthetic LR");
    assert.deepEqual(got.instructions.map(i=>i.offset),[0,2]);
    for(const [at,op] of [[0,move|8],[0,move^(reg===11?1:2)],[2,bx^8],[2,0x4687|(reg<<3)]]){
        const alt=Buffer.from(b);alt.writeUInt16LE(op,src+at);
        assert(classify(alt,bank).findings.length,"different producer/consumer must not be guessed");
    }
    for(const entryPoints of [[dst|1,(dst+2)|1],[(dst+2)|1,dst|1]])
        assert(classify(b,{...bank,entryPoints}).findings.length,"direct entry skips MOV from LR");
}
console.log("PASS copied Thumb low/high LR alias returns and twelve strict refusals");
