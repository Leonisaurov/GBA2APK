"use strict";
const assert=require("node:assert/strict"),{literalThumbLink}=require("../local-thumb-dispatch"),r=0x08000000;
for(const [start,target,source] of [[0x170,0x2a0,0x1a0],[0x260,0x36a,0x2d8]]){
    const b=Buffer.alloc(0x400),h=(p,w)=>b.writeUInt16LE(w,p),w=(p,v)=>b.writeUInt32LE(v,p);
    const end=start+10,arg=start+4,argPool=source+4;
    h(start,0x4800|((source-((start+4)&~3))>>2));h(start+2,0x4686);
    h(arg,0x2000);h(arg+2,0x4900|((argPool-((arg+6)&~3))>>2));h(arg+4,0x2220);h(end,0xf803);
    w(source,r+target-6);w(argPool,0x02000200);h(target,0x4770);
    const seen=new Set(Array.from({length:6},(_,i)=>r+start+2*i));
    const want={producer:r+start,suffix:r+end,target:(r+target)|1,form:"literal-args"};
    assert.deepEqual(literalThumbLink(b,end,seen),want);
    const negative=(p,value,word=false)=>{
        const m=Buffer.from(b);if(word)m.writeUInt32LE(value,p);else m.writeUInt16LE(value,p);
        assert.equal(literalThumbLink(m,end,seen),null);
    };
    negative(arg,0x4700);negative(arg,0x469e);negative(source,r+target+1,true);
    negative(source,r+source-6,true);negative(source,0x02000000,true);
    negative(source,r+argPool-6,true);negative(source,r+argPool+2-6,true);
    negative(source,r+b.length-6,true);
    const last=Buffer.from(b);last.writeUInt32LE(r+b.length-2-6,source);
    assert.equal(literalThumbLink(last,end,seen)?.target,(r+b.length-2)|1);
    for(const p of [start,start+2,arg+2]){
        const copy=new Set(seen);copy.delete(r+p);
        assert.equal(literalThumbLink(b,end,copy),null);
    }
}
console.log("PASS two literal-to-LR argument veneers; rejects twenty-two unproved, interfering or out-of-range variants");
