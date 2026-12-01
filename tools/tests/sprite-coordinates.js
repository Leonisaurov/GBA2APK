"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../sprite-layout"),ROM=0x08000000;
const dir=process.argv[2];
for(const [i,call,ctor,tpl,base] of [[0,0xc00,0x320,0xa00,0xcf0],[1,0xdc0,0x370,0xb40,0xeb0]]){
    const rom=Buffer.alloc(0x1600);fs.readFileSync(`${dir}/sprite-layout-${i}.gba`).copy(rom);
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
    const offsets=0x147e+i*0x40,caller=0x1180+i*0x80,helper=0x1000+i*0x40,
        q=caller+8,loop=q+66,slot=caller+0x60,n=5+i;
    const bl=(p,d)=>{const link=d-p-4;seq(p,[0xf000|((link>>12)&2047),0xf800|(link>>1&2047)]);};
    h(caller-2,0x2400);lit(caller,1,slot);w(slot,ROM+offsets);
    seq(caller+2,[0x1861,0x220a,0x5eb0,0x7809,0x1840,0x2101,0x9100,0x4649,0x4642,0x1c3b]);
    bl(q+14,helper);
    seq(loop-4,[0x3401,0x2c00|n-1,0xdd00|(((caller-loop-4)>>1)&255)]);
    seq(helper,[0xb5f0,0x4647,0xb480,0x1c04,0x1c0d,0x4690,0x1c1f,0x9806]);
    seq(helper+32,[0x1409,0x042a,0x1412,0x2300]);bl(helper+40,ctor);
    const alternate=0x1340+i*0x60,other=helper+28,otherPool=helper+48;
    rom.copy(rom,alternate,tpl,tpl+24);h(alternate,0x110+i);
    seq(helper+16,[0x2800,0xd003,0x4800,0xe002]);
    w(helper+24,ROM+alternate);lit(other,0,otherPool);w(otherPool,ROM+tpl);h(helper+30,0x0421);
    const checkAlternates=b=>api.prepare(b).plans[0].rows;
    assert.equal(checkAlternates(rom).has(ROM+alternate),true);
    for(const [at,change] of [[helper+18,0xda03],[helper+22,0xe003]]){
        const changed=Buffer.from(rom);changed.writeUInt16LE(change,at);
        assert.equal(checkAlternates(changed).has(ROM+alternate),false);
    }
    const row=Array.from({length:n},(_,j)=>(3*j*j+127+4*i*j)&255);
    rom.set(row,offsets);
    const inspectOffset=r=>api.prepare(r).plans[0].offsets;
    assert.deepEqual(inspectOffset(rom).get(ROM+q)?.offsets,row);
    for(const bad of [b=>b.writeUInt16LE(0xdd00,loop),b=>b.writeUInt16LE(0x2c21,loop-2),
        b=>b.writeUInt32LE(ROM+tpl,slot),b=>b.writeUInt16LE(0x1411,helper+36)]){
        const b=Buffer.from(rom);bad(b);assert.equal(inspectOffset(b).size,0);
    }
    const sibling=0xa80+i*0x280,siblingPool=sibling+0x38,reader=sibling+10;
    lit(sibling,0,siblingPool);lit(sibling+2,1,siblingPool+4);
    w(siblingPool,ROM+tpl);w(siblingPool+4,ROM+base);
    seq(sibling+4,[0x0092,0x1852,0x2300,0x5ed1,0x2302,0x5ed2,0x2303]);bl(sibling+18,ctor);
    h(sibling+22,0xe7fe);
    w(call+0x48,ROM+sibling+1); // explicit second entry for the Java probe
    const siblings=r=>api.prepare(r).sites;
    assert.deepEqual(inspect(rom).get(ROM+load).siblings,[ROM+reader]);
    assert.match(siblings(rom).get(ROM+reader),/R\[2\],0,true/);
    assert.match(siblings(rom).get(ROM+reader+4),/R\[2\],2,true/);
    for(const [at,val,width] of [[siblingPool,ROM+tpl+4,4],[siblingPool+4,ROM+base+4,4],[sibling+4,0x00d2,2],
        [reader+4,0x5ed1,2],[sibling+20,0xf800,2]]){
        const bad=Buffer.from(rom);
        if(width===4)bad.writeUInt32LE(val>>>0,at);else bad.writeUInt16LE(val,at);
        assert.equal(siblings(bad).has(ROM+reader),false);
    }
    fs.writeFileSync(`${dir}/sprite-coordinates-${i}.gba`,rom);
    fs.writeFileSync(`${dir}/sprite-coordinates-${i}.expect`,[ROM+call,ROM+base,pairs.length,...pairs.flat(),ROM+offsets,row.length,...row,ROM+alternate,0x110+i,ROM+sibling+1].join(" ")+"\n");
}
console.log("PASS two bounded OBJ coordinate and byte offset groups, sibling callers and 34 rejecting mutations");
