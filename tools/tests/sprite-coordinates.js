"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../sprite-layout"),ROM=0x08000000;
const dir=process.argv[2];
for(const [i,call,ctor,tpl,base] of [[0,0xc00,0x320,0xa00,0xcf0],[1,0xdc0,0x370,0xb40,0xeb0]]){
    const rom=Buffer.alloc(0x1100);fs.readFileSync(`${dir}/sprite-layout-${i}.gba`).copy(rom);
    const w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p),seq=(a,v)=>v.forEach((x,j)=>h(a+2*j,x));
    const load=call+10,pool=call+0xa0,delta=ctor-(load+8)-4,count=3+i;
    const pairs=[[-8,79],[131,-7],[302,140],[-72,-64]].slice(0,count);
    // Check the three translated accesses in the real Thumb block without
    // depending on the synthetic constructor's already-tested callback.
    w(0x208,ROM+call+1);
    const lit=(p,r,a)=>h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));
    lit(call,0,pool);lit(call+2,1,pool+4);w(pool,ROM+tpl);w(pool+4,ROM+base);
    seq(call+4,[0x00b6,0x1876,0x2300,0x5ef1,0x2302,0x5ef2,0x2302,0xf000|((delta>>12)&2047),0xf800|(delta>>1&2047)]);
    h(load+12,0xe7fe);seq(load+42,[0x8870,0x0100,0x8638,0xe7fe]);
    seq(load+70,[0x8810,0x3001,0x8010,0x0400,0x0c00,0x2800|count-1,0xd918]);
    pairs.forEach(([x,y],n)=>{h(base+4*n,x&65535);h(base+4*n+2,y&65535);});
    const inspect=r=>api.prepare(r).plans[0].coordinates;
    assert.deepEqual(inspect(rom).get(ROM+load)?.pairs,pairs);
    for(const bad of [
        b=>b.writeUInt16LE(0xda18,load+82),b=>b.writeUInt16LE(0x281f,load+80),
        b=>b.writeUInt32LE(ROM+base+1,pool+4),b=>b.writeUInt16LE(600,base+2),
        b=>b.writeUInt16LE(0x5af1,load),b=>b.writeUInt32LE(ROM+tpl,pool+4)
    ]){const b=Buffer.from(rom);bad(b);assert.equal(inspect(b).size,0);}
    fs.writeFileSync(`${dir}/sprite-coordinates-${i}.gba`,rom);
    fs.writeFileSync(`${dir}/sprite-coordinates-${i}.expect`,[ROM+call,ROM+base,...pairs.flat()].join(" ")+"\n");
}
console.log("PASS two bounded OBJ coordinate groups and 12 rejecting mutations");
