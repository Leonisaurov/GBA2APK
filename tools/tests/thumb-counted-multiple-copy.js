"use strict";
const assert=require("node:assert/strict");
const {inspect}=require("../thumb-counted-multiple-copy");
const R=0x08000000;
function fixture(id) {
    const rom=Buffer.alloc(0x500);
    const entry=R+(id?0xe6:0xc4), predecessor=entry-2, loop=entry+6;
    const source=R+(id?0x354:0x280), destination=id?0x03002610:0x020003a0;
    const regs=id?[6,2,3]:[1,2,3], lanes=id?[0,4,5,7]:[0];
    const mask=lanes.reduce((m,r)=>m|(1<<r),0), stride=lanes.length*4, size=5*stride;
    const put=(addr,op)=>rom.writeUInt16LE(op,addr-R);
    const literals=id?[[regs[2],size],[regs[0],source],[regs[1],destination]]:
        [[regs[0],source],[regs[1],destination],[regs[2],size]];
    for (let i=0;i<3;i++) {
        const p=entry+2*i, [reg,val]=literals[i], pool=R+0x1c0+i*4;
        put(p,val===size&&!id?0x2000|(reg<<8)|size:0x4800|(reg<<8)|((pool-((p+4)&~3))/4));
        rom.writeUInt32LE(val,pool-R);
    }
    [0xc800|(regs[0]<<8)|mask,0xc000|(regs[1]<<8)|mask,
        0x3800|(regs[2]<<8)|stride,0xd1fb,0x4770].forEach((o,i)=>put(loop+2*i,o));
    const incoming=new Map();
    for(let p=entry;p<=entry+14;p+=2) incoming.set(p,{complete:true,from:new Set(p===loop?[p-2,p+6]:[p-2])});
    const owns=x=>x.start===source&&x.end===source+size&&x.kind==="initialized-data";
    return {rom, entry, predecessor, loop, source,destination,regs,lanes,size,stride,put,incoming,owns};
}
for (const id of [0,1]) {
    const x=fixture(id), p=inspect(x.rom,x);
    assert.ok(p);
    assert.deepEqual(p.lanes,x.lanes);
    assert.equal(p.source,x.source);
    assert.equal(p.destination,x.destination);
    assert.equal(p.iterations,5);
    assert.equal(p.bytesPerIteration,x.stride);
    assert.equal(p.bytes,x.size);
    assert.equal(p.exit,x.loop+8);
    for (const alter of [
        y=>y.owns=()=>false,
        y=>y.owns=()=>({kind:"initialized-data"}),
        y=>y.incoming.delete(y.loop+2),
        y=>y.incoming.get(y.loop).complete=false,
        y=>y.incoming.get(y.loop).from.add(y.entry),
        y=>y.incoming.get(y.entry).from.clear(),
        y=>y.put(y.loop,0xc800|(y.regs[0]<<8)|(1<<y.regs[0])),
        y=>y.put(y.loop+2,0xc000),
        y=>y.put(y.loop+4,0x3800|(y.regs[2]<<8)|2),
        y=>y.put(y.loop+6,0xd1fc),
        y=>y.rom.writeUInt32LE(y.entry,0x1c0+(id?4:0)),
        y=>y.rom.writeUInt32LE(0x03007ff8,0x1c0+(id?8:4)),
        y=>id?y.rom.writeUInt32LE(0,0x1c0):y.put(y.entry+4,0x2300),
        y=>id?y.rom.writeUInt32LE(0x21,0x1c0):y.put(y.entry+4,0x2303),
    ]) {
        const y=fixture(id); alter(y); assert.equal(inspect(y.rom,y),null);
    }
}
console.log("Thumb counted multiple-copy diagnostic: two layouts, 28 refusals");
