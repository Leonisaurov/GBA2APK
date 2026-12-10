"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../stack-flash-reader");
const dir=process.argv[2],BASE=0x08000000,SAVE=0x0e000108;
for(const [id,p,leaf] of [[0,0x340,0x2c0],[1,0x430,0x350]]){
    const b=Buffer.alloc(0x800),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const bl=(p,to)=>{const x=to-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,reg,at,v)=>{h(p,0x4800|(reg<<8)|((at-((p+4)&~3))/4));w(at,v);};
    const slot=0x03000400+id*16,sp=0x03007000-id*64;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,BASE+0x221);
    [0xb500,0xb084,0x4668].forEach((v,i)=>h(0x220+2*i,v));bl(0x226,p);
    lit(0x22a,3,0x240,slot);h(0x22c,0x681b);lit(0x22e,0,0x244,SAVE);
    bl(0x230,0x238);h(0x234,0x275e);h(0x236,0xe7fe);h(0x238,0x4718);
    h(leaf,0x7800);h(leaf+2,0x4770);
    [0xb500,0x1c02,0,0x1c50,0x6008,0,0x2001,0x4043,0,0,0x1a40,0x03c0,0xe00c]
      .forEach((v,i)=>h(p+2*i,v));
    lit(p+4,1,p+28,slot);lit(p+10,3,p+32,BASE+leaf+1);
    lit(p+16,0,p+36,BASE+leaf+5);lit(p+18,1,p+32,BASE+leaf+1);
    [0x8818,0x8010,0x3302,0x3202,0x1e48,0x0400,0x0c01,0x2900,0xd1f6,0xbc01,0x4700]
      .forEach((v,i)=>h(p+40+2*i,v));
    assert.equal(api.prepare(b).size,1);
    for(const m of [
        x=>x.writeUInt16LE(0x7801,leaf),x=>x.writeUInt16LE(0x4700,leaf+2),
        x=>x.writeUInt32LE(BASE+leaf+7,p+36),x=>x.writeUInt32LE(0x04000000,p+28),
        x=>x.writeUInt16LE(0x6010,p+42),x=>x.writeUInt16LE(0xd1f4,p+56)
    ]){const x=Buffer.from(b);m(x);assert.equal(api.prepare(x).size,0);}
    fs.writeFileSync(`${dir}/stack-reader-${id}.gba`,b);
    fs.writeFileSync(`${dir}/stack-reader-${id}.expect`,[slot,sp,SAVE,0x53+id].join(" ")+"\n");
}
console.log("PASS two SDK stack flash reader layouts and 12 rejecting mutations");
