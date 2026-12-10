"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2],crt=require("../crt-resource-audit"),
    prep=require("../vram-tile-uploads").vramTileUploads;
for(const [id,v,armSrc,armDest,dst,t,base] of [[0,0x750,0xa00,0x03002800,0x06011000,0x1d00,0x1a00],[1,0x820,0xbf0,0x02001100,0x06013000,0x1e20,0x1b00]]){
    const [pRaw,oldDst,oldSrc]=fs.readFileSync(`${out}/vram-upload-${id}.expect`,"utf8").trim().split(" ").map(Number);
    const tiles=id?6:8,tileBytes=32*tiles;
    const p=pRaw-ROM,b=fs.readFileSync(`${out}/vram-upload-${id}.gba`),refs=(p+0x90)&~3;
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),seq=(q,...v)=>v.forEach((n,i)=>h(q+2*i,n));
    const lit=(q,r,k,v)=>{h(q,0x4800|r<<8|((k-((q+4)&~3))>>>2));w(k,v);};
    const bl=(q,t)=>{const d=(t-q-4)>>1;seq(q,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    seq(p,0,0,0,0x0020,0x2220,0xcd02,0x3420,0,0,0x42b4,0xd1f7,0xe7fe);
    lit(p,4,refs,dst);lit(p+2,5,refs+4,ROM+t);lit(p+4,6,refs+8,dst+tileBytes);bl(p+14,v);
    for(let i=0;i<tiles;i++)w(t+i*4,ROM+base+i*32);
    for(let i=0;i<tileBytes;i++)b[base+i]=(i*7+id*19)&255;
    const banks=x=>crt.closedPlans(x,true).flatMap(g=>g.rows.flatMap(r=>r.bank?[r.bank]:[])),model=x=>prep(x,banks(x));
    assert.deepEqual(model(b).tablePlans,[{entry:armDest,site:ROM+p+10,table:ROM+t,source:ROM+base,destination:dst,tiles}]);
    for(const edit of [
        x=>x.writeUInt32LE(dst+tileBytes-2,refs+8),x=>x.writeUInt32LE(dst+2,refs),
        x=>x.writeUInt32LE(ROM+t+4,refs+4),x=>x.writeUInt32LE(ROM+base+4,t+4),
        x=>x.writeUInt16LE(0xcd03,p+10),x=>x.writeUInt16LE(0xd1f6,p+20),
    ]){const x=Buffer.from(b);edit(x);assert.equal(model(x).tablePlans.length,0);assert.equal(model(x).plans[0]?.copies.length,3);}
    fs.writeFileSync(`${out}/vram-pointer-${id}.gba`,b);
    fs.writeFileSync(`${out}/vram-pointer-${id}.expect`,[ROM+p+22,dst,ROM+t,ROM+base,id,pRaw,oldDst,oldSrc,tiles].join(" ")+"\n");
    const orig=Buffer.from(b);orig.writeUInt32LE(ROM+armSrc+56,v+8);
    fs.writeFileSync(`${out}/vram-pointer-${id}.ref`,orig);
}
console.log("PASS two independently sized VRAM pointer layouts with ordered ownership and 12 static negative variants");
