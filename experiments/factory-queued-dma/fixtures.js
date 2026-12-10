"use strict";
const fs=require("node:fs"), assert=require("node:assert/strict");
const base=fs.readFileSync(process.argv[2]+"/heap-lz-1.gba");
const out=process.argv[2], api=require("../../tools/heap-lz77-assets");
const rom=0x08000000, src=0x8000800, entry=0x260, asset=0x800;
const bytes=Array.from({length:16},(_,i)=>((i*29)^0xba)&255);
const h=(b,p,x)=>b.writeUInt16LE(x,p), w=(b,p,x)=>b.writeUInt32LE(x>>>0,p);
const bl=(b,p,d)=>{let x=d-p-4;h(b,p,0xf000|((x>>12)&2047));h(b,p+2,0xf800|((x>>1)&2047));};
const lit=(b,p,r,slot,value)=>{h(b,p,0x4800|(r<<8)|((slot-((p+4)&~3))/4));w(b,slot,value);};
for (const kind of ["valid","source-alias","unowned-queue","vram-alias"]) {
    const b=Buffer.from(base);
    // Caller queues four words from returned EWRAM to the VRAM consumer.
    // R2 is a fixture-only queue-enable field in its own IWRAM slot.
    bl(b,entry+18,0x2b0);h(b,entry+22,0x2779);h(b,entry+24,0xe7fe);
    lit(b,0x2b0,2,0x2e0,0x0300650c);h(b,0x2b2,0x7812);h(b,0x2b4,0x2a01);
    h(b,0x2b6,0xd107); // BNE to BX LR, no MMIO if queue-enable is not exactly 1
    lit(b,0x2b8,2,0x2e4,0x040000d4);h(b,0x2ba,0x6010);
    lit(b,0x2bc,3,0x2e8,(kind==="vram-alias"?0x06018040:0x06001040));h(b,0x2be,0x6053);
    lit(b,0x2c0,3,0x2ec,0x84000004);h(b,0x2c2,0x6093);
    h(b,0x2c4,0x4770);h(b,0x2c6,0x4770);h(b,0x2c8,0x4770);
    w(b,asset,0x1010); b[asset+4]=0;b[asset+13]=0;
    bytes.slice(0,8).forEach((v,i)=>b[asset+5+i]=v);
    bytes.slice(8,16).forEach((v,i)=>b[asset+14+i]=v);
    if(kind==="source-alias") w(b,entry+0x40,0x02005400);
    // Replace backward-slice STR SP with a write-through unknown pointer in
    // an unexecuted negative fixture. Cannot derive the queue's source now.
    if(kind==="unowned-queue") h(b,entry+6,0x6010);
    const a=api.prepare(b);
    assert.equal(a.assets.has(src),kind==="valid"||kind==="vram-alias",kind);
    fs.writeFileSync(out+"/two-region-"+kind+".gba",b);
}
fs.writeFileSync(out+"/two-region.expect",bytes.join(" ")+"\n");
