"use strict";
const assert=require("node:assert/strict");
const {discover,prepare}=require("../pcm-lowering");
const BASE=0x08000000;
function fixture(shift,channel){
    const rom=Buffer.alloc(0x900),call=0xc0+shift,loader=0x220+shift;
    const initial=0x420+shift,next=initial+0x20,src=0x600+shift;
    const h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v,p);
    const l=(p,r,slot)=>h(p,0x4800|(r<<8)|((slot-((p+4)&~3))>>2));
    const descriptor=(off,source,end)=>[-1200>>>0,32,BASE+source,end].forEach((v,i)=>w(off+4*i,v));
    const ops=[0x1c03,0x4800,0x8841,0x4a00,0x4311,0x8041,0x4800,0x2100,0x8141,
        0x6899,0x6001,0x4900,0x6041,0x6859,0x0889,0x8101,0x4900,0x8141,0x4800,0x6819,
        channel?0x8081:0x8001,0x21c0,channel?0x80c1:0x8041,0x4800,0x2100,
        channel?0x6882:0x6802,0x6011,channel?0x68c2:0x6842,0x6013,0x4770];
    ops.forEach((v,i)=>h(loader+2*i,v));
    const vals=[0x04000080,channel?0x8000:0x800,channel?0x040000c8:0x040000bc,
        0x040000a0+4*channel,0xb640,0x04000100,BASE+loader+0x80];
    [1,3,6,11,16,18,23].forEach((i,n)=>{
        const slot=loader+0x40+4*n;l(loader+2*i,(ops[i]>>8)&7,slot);w(slot,vals[n]);
    });
    [0x02001200,0x02001204,0x02001208,0x0200120c].forEach((v,i)=>w(loader+0x80+i*4,v));
    l(call,0,call+0x20);l(call+2,3,call+0x24);h(call+4,0x469e);h(call+6,0xf800);
    w(call+0x20,BASE+initial);w(call+0x24,BASE+loader);
    descriptor(initial,src,BASE+next);descriptor(next,src+0x40,BASE+initial);
    descriptor(next+0x20,src+0x80,0); // shape without a proved path
    return {rom,call,loader,initial,next,src,h,w};
}
for(const [shift,channel] of [[0,0],[0x40,1]]){
    const t=fixture(shift,channel);
    const tags=discover(t.rom);
    const wanted=[t.initial,t.next].map(off=>channel+" "+off.toString(16).padStart(8,"0")).join("\n");
    assert.equal(tags,wanted);
    const p=prepare(t.rom,tags);
    assert.deepEqual(p.records.map(r=>[r.channel,r.start,r.count,r.reload]),[[channel,t.src,32,-1200],[channel,t.src+64,32,-1200]]);
    assert(p.sites.has(BASE+t.loader+18));
}
const invalid=[
    t=>t.h(t.call+4,0x4686),             // wrong LR source
    t=>t.h(t.call+6,0xf801),             // target adjusted
    t=>t.w(t.call+0x24,BASE+t.loader+1), // ARMv4T half-BL suffix is not BX
    t=>t.w(t.call+0x20,BASE+t.initial+2),
    t=>t.h(t.loader+2*20,0x8081),       // wrong channel-shaped consumer
    t=>t.w(t.initial,0),
    t=>t.w(t.initial+4,31),
    t=>t.w(t.initial+8,BASE+t.next),    // sample overlaps next descriptor
    t=>t.w(t.initial+8,BASE+t.call),
    t=>t.w(t.next+0x0c,BASE+0x901),     // chain points outside cartridge
];
for(const [i,mutate] of invalid.entries()){
    const t=fixture(0,0);mutate(t);
    assert.equal(discover(t.rom),"","invalid shape "+i);
}
console.log("PASS automatic grouped PCM discovery: two channel/layout variants, bounded cyclic chains and ten rejected controls");
// Sparse test carrier avoids allocating 32 MiB of dummy samples: discovery
// must not inspect PCM sample contents or expand the backing buffer.
function sparse(prefix,length,calls,loader){
    return {
        length,
        readUInt16LE:p=>prefix.readUInt16LE(p),
        readUInt32LE:p=>prefix.readUInt32LE(p),
        readInt32LE:p=>prefix.readInt32LE(p),
        matchHalfwords:(mask,value)=>value===0xf800?calls:[loader],
    };
}
const TWO_MIB=2*1024*1024, MAX=16*TWO_MIB;
{
    const t=fixture(0,0);
    const r=sparse(t.rom,MAX+0x4000,[t.call+6,t.call+6],t.loader);
    t.w(t.initial+4,MAX/2);t.w(t.initial+8,BASE+0x1000);
    t.w(t.next+4,MAX/2);t.w(t.next+8,BASE+0x1000+MAX/2);
    assert.equal(discover(r).split("\n").length,2,"32 MiB exact, duplicate call not counted");
    t.w(t.next+4,MAX/2+4);
    assert.equal(discover(r),"","one word above sample cap rejected");
}
for(const n of [64,65]){
    const t=fixture(0,0), rom=Buffer.alloc(0x8000);
    t.rom.copy(rom);
    const calls=[];
    for(let i=0;i<n;i++){
        const call=0x1800+16*i,off=0x3000+16*i;
        calls.push(call+6);
        [0x4801,0x4b02,0x469e,0xf800].forEach((op,j)=>rom.writeUInt16LE(op,call+2*j));
        rom.writeUInt32LE(BASE+off,call+8);rom.writeUInt32LE(BASE+t.loader,call+12);
        [-1200>>>0,8,BASE+0x6000+8*i,0].forEach((value,j)=>rom.writeUInt32LE(value,off+4*j));
    }
    const tags=discover(sparse(rom,rom.length,calls,t.loader));
    assert.equal(tags===""?0:tags.split("\n").length,n===64?64:0,"file-budget boundary");
}
console.log("PASS automatic PCM budgets at 64 files and 32 MiB, with deduplicated observations");
