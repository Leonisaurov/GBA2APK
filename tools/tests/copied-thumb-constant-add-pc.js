"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),ROM=0x08000000;
for(const [start,dest,reg,delta] of [[0x460,0x03000900,2,6],[0x702,0x02001906,5,11]]){
    const b=Buffer.alloc(0x1000),w=(off,op)=>b.writeUInt16LE(op,start+off),land=6+(delta&~1),
        bank={source:ROM+start,dest,bytes:24,entryPoints:[dest|1]};
    w(0,0x2000|reg<<8|delta);w(2,0x4487|reg<<3);w(4,0x46a7);w(land,0x4770);
    const good=classify(b,bank,true);
    assert.deepEqual(good.findings,[]);
    assert.deepEqual(good.instructions.map(x=>x.offset),[0,2,land]);
    assert.deepEqual(good.entries,[dest|1,(dest+land)|1]);
    assert.deepEqual(good.stateChanges,[]);
    function mut(off,ins){const m=Buffer.from(b);m.writeUInt16LE(ins,start+off);return m;}
    for(const bad of [mut(0,0x46c0),mut(0,0x2000|((reg+1)&7)<<8|delta),mut(2,0x44c7|reg<<3),mut(0,0x2000|reg<<8|254)])
        assert(classify(bad,bank).findings.length,"unknown producer/register or outside the bank");
    for(const keys of [[dest|1,(dest+2)|1],[(dest+2)|1,dest|1]])
        assert(classify(b,{...bank,entryPoints:keys}).findings.length,"alternate edge skips MOVS");
}
console.log("PASS copied Thumb constant ADD PC: two phases and twelve refusals");
