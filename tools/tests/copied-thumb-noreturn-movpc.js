"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit");
for(const [src,dst,entry] of [[0x440,0x03000680,16],[0x780,0x02001904,18]]){
    const b=Buffer.alloc(0x1000),h=(off,v)=>b.writeUInt16LE(v,src+off),
        bank={source:0x08000000+src,dest:dst,bytes:32,entryPoints:[dst|1]};
    h(0,0xf000);h(2,0xf800|((entry-4)>>1));
    h(4,0x4780); // explicitly unsupported Thumb-2/ARMv5 BLX
    h(entry,0x46ff);h(entry+2,0x4780);h(entry+4,0xe7fc);
    const x=classify(b,bank,true);
    assert.deepEqual(x.nonReturningCalls,[{site:dst,target:dst+entry,isa:"Thumb"}]);
    assert.deepEqual(x.findings,[]);
    assert.deepEqual(x.instructions.map(q=>q.offset),[0,entry,entry+4]);
    for(const op of [0x4770,0x4687,0x4780,0xd0fc,0xe018]){
        const bad=Buffer.from(b);bad.writeUInt16LE(op,src+entry+4);
        const got=classify(bad,bank,true);
        assert.deepEqual(got.nonReturningCalls,[],"alternate path can return/escape or is unknown");
        assert(got.findings.includes("opcode no traducido"),"call continuation stays reachable when not proved");
    }
    for(const off of [4,entry+2]){
        const direct=classify(b,{...bank,entryPoints:[dst|1,(dst+off)|1]});
        assert(direct.findings.includes("opcode no traducido"),"independent entry must still decode");
    }
}
console.log("PASS copied Thumb BL to MOV PC closed loop, both phases and fourteen strict negatives");
