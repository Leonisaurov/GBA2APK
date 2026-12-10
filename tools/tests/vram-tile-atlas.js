"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2],crt=require("../crt-resource-audit"),
    prep=require("../vram-tile-uploads").vramTileUploads;
const FILL=[0xe1a02c02,0xe1822422,0xe1822822,0xe1a03002,0xe3510040,0xba00000c,0xe92d03f0,0xe1a04002,
    0xe1a05003,0xe1a06002,0xe1a07003,0xe1a08002,0xe1a09003,0xe2511020,0xa8a003fc,0xcafffffc,
    0xe8bd03f0,0x012fff1e,0xe2811020,0xe2511008,0xa8a0000c,0xcafffffc,0x012fff1e,0xe2911004,
    0xa4802004,0x012fff1e,0xe1b01f81,0x20c020b2,0x44c02001,0xe12fff1e];
for(const [id,head,copyV,copySrc,atlas,blank,tiles] of [
    [0,0x240,0x750,0xa00,0x2200,0x06004000,40],[1,0x2b0,0x820,0xbf0,0x2400,0x0600a000,124],
]){
    const b=Buffer.alloc(0x4000);fs.readFileSync(`${out}/vram-pointer-${id}.gba`).copy(b);
    const old=fs.readFileSync(`${out}/vram-pointer-${id}.expect`,"utf8").trim().split(" ").map(Number);
    const p=old[0]-ROM,fill=0x2100,veneer=0x2080,fillDest=0x03003100,refs=(p+0xc0)&~3,stop=p+22;
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),seq=(q,...v)=>v.forEach((n,i)=>h(q+2*i,n));
    const lit=(q,r,k,v)=>{h(q,0x4800|r<<8|((k-((q+4)&~3))>>>2));w(k,v);};
    const bl=(q,t)=>{const d=(t-q-4)>>1;seq(q,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    [ROM+fill,fillDest,0x84000000|FILL.length,0,0,0].forEach((v,i)=>w(head+0x8c+4*i,v));
    FILL.forEach((v,i)=>w(fill+4*i,v));w(veneer,0xe7fd4778);w(veneer+4,0xe51ff004);w(veneer+8,fillDest);
    seq(p,0x2200,0x2120,0,0,0,0x2200|(tiles*2),0,0x0112,0,0,0,0xe7fe);
    lit(p+4,0,refs,blank);bl(p+6,veneer);lit(p+12,1,refs+4,ROM+atlas);lit(p+16,0,refs+8,blank+32);bl(p+18,copyV);
    for(let i=0;i<tiles*32;i++)b[atlas+i]=((i*29^(i>>>5))*7+id)&255;
    const banks=x=>crt.closedPlans(x,true).flatMap(g=>g.rows.flatMap(r=>r.bank?[r.bank]:[])),model=x=>prep(x,banks(x));
    assert.equal(model(b).atlasPlans[0]?.tiles,tiles);
    for(const bad of [
        x=>x.writeUInt16LE(0x2210,p+2),x=>x.writeUInt32LE(blank+64,refs+8),
        x=>x.writeUInt32LE(fillDest+4,veneer+8),x=>x.fill(1,atlas,atlas+32*tiles),
        x=>x.writeUInt16LE(0x2210,p+10),x=>x.writeUInt16LE(0x00d2,p+14),
    ]){const x=Buffer.from(b);bad(x);assert.equal(model(x).atlasPlans.length,0);assert.equal(model(x).tablePlans.length,1);}
    fs.writeFileSync(`${out}/vram-atlas-${id}.gba`,b);
    fs.writeFileSync(`${out}/vram-atlas-${id}.expect`,[ROM+stop,blank,ROM+atlas,tiles,id].join(" ")+"\n");
    const orig=Buffer.from(b);orig.writeUInt32LE(ROM+copySrc+56,copyV+8);orig.writeUInt32LE(ROM+fill,veneer+8);
    fs.writeFileSync(`${out}/vram-atlas-${id}.ref`,orig);
}
console.log("PASS exact blank tile and bounded 40/124 tile atlases plus 12 near misses");
