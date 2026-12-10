"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),R=0x08000000;
for(const [start,dest,site,target,instr] of [
    [0x500,0x03000900,4,20,0x128ff008], // ADDNE pc,pc,#8
    [0x800,0x02001000,16,8,0x124ff010], // SUBNE pc,pc,#16
]){
    const b=Buffer.alloc(0x1000),w=(off,x)=>b.writeUInt32LE(x>>>0,start+off);
    w(site,instr);w(site+4,0xe12fff1e);w(target,0xe12fff1e);
    const bank={source:R+start,dest,bytes:28,entryPoints:[dest+site]};
    const got=classify(b,bank,true);
    assert.deepEqual(got.findings,[]);
    assert.deepEqual(got.instructions.map(x=>x.offset).sort((a,b)=>a-b),[site,site+4,target].sort((a,b)=>a-b));
    assert(got.entries.includes(dest+target));assert.deepEqual(got.stateChanges,[]);
    const bad=()=>Buffer.from(b);
    for(const op of [instr|0x00100000,instr^0x00010000,0xe28ff0ff]){
        const c=bad();c.writeUInt32LE(op>>>0,start+site);
        assert(classify(c,bank).findings.length);
    }
    const nv=bad();nv.writeUInt32LE((0xf0000000|(instr&0x0fffffff))>>>0,start+site);
    const ignored=classify(nv,bank,true);
    assert.deepEqual(ignored.findings,[]);
    assert.deepEqual(ignored.instructions.map(q=>q.offset),[site,site+4]);
}
console.log("PASS copied ARM PC-relative data-processing edges: forward, backward, NV and six negatives");
