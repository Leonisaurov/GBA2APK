"use strict";
const assert=require("node:assert/strict"),{inspect}=require("../copied-interworking-proof");
const base=0x08000000;
for(const [off,dst,leaf] of [[0x500,0x03000680,0x800],[0x700,0x03000808,0xa20]]){
    const b=Buffer.alloc(0x1000);
    const copy={role:"copy",bytes:32,source:base+off,destination:dst};
    for(let p=off;p<off+32;p+=16){
        b.writeUInt16LE(0x4778,p);b.writeUInt16LE(0xe7fd,p+2);
        b.writeUInt32LE(0xe59fc000,p+4);b.writeUInt32LE(0xe12fff1c,p+8);
        b.writeUInt32LE(base+leaf+1,p+12);
    }
    b.writeUInt16LE(0x3007,leaf);b.writeUInt16LE(0x2800,leaf+2);b.writeUInt16LE(0x4770,leaf+4);
    assert.deepEqual(inspect(b,copy,[copy]).forwarders.map(r=>[r.thumb,r.arm,r.destination,r.literal]),
        [[dst+1,dst+4,base+leaf+1,12],[dst+17,dst+20,base+leaf+1,28]]);
    for(const [at,value,bytes] of [[off+2,0xe7fe,2],[off+4,0xe59f0000,4],[off+12,base+leaf,4],
        [leaf,0x6008,2],[leaf,0x3401,2],[leaf+4,0x4710,2],[off+18,0x46c0,2]]){
        const bad=Buffer.from(b);
        if(bytes===2)bad.writeUInt16LE(value,at);else bad.writeUInt32LE(value>>>0,at);
        assert.equal(inspect(bad,copy,[copy]),null,at.toString(16));
    }
    assert.equal(inspect(b,copy,[copy,{role:"copy",bytes:4,source:base+leaf}]),null);
}
console.log("PASS dos bancos de puentes ARM/Thumb reubicados; ocho mutaciones por banco rechazadas");
