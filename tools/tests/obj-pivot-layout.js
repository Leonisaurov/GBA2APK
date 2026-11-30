"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../obj-pivot-layout");
const dir=process.argv[2],ROM=0x08000000;
const sizes=[[[8,8],[16,16],[32,32],[64,64]],[[16,8],[32,8],[32,16],[64,32]],[[8,16],[8,32],[16,32],[32,64]]];
for(const [id,entry,fn,table] of [[0,0x240,0x340,0x621],[1,0x2a0,0x448,0x735]]){
    const b=Buffer.alloc(0x900),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const pool=fn+0x54;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);
    bl(entry,fn);h(entry+4,0x277a);h(entry+6,0xe7fe);
    [0xb570,0x1c06,0x0609,0x0612,0x061b,0x0e1b,0x4c00,0x0dd2,0x0d49,0x1852,0x1910,
        0x7805,0x3401,0x1912,0x7811,0x2002,0x4003,0x2b00,0xd003,0x0668,0x0e05,0x0648,0x0e01,
        0x1c30,0x3028,0x7005,0x3001,0x7001,0xbc70,0xbc01,0x4700].forEach((v,i)=>h(fn+2*i,v));
    h(fn+12,0x4c00|((pool-((fn+16)&~3))/4));w(pool,ROM+table);
    sizes.flat(2).forEach((d,i)=>b[table+i]=(-d/2)&255);
    assert.equal(api.prepare(b).size,2);
    for(const m of [
        x=>x.writeUInt8(0,table+23),x=>x.writeUInt16LE(0x7829,fn+28),
        x=>x.writeUInt16LE(0x3481,fn+24),x=>x.writeUInt32LE(ROM+table+1,pool),
        x=>x.writeUInt16LE(0x0510,fn+20)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(api.prepare(bad).size,0);}
    fs.writeFileSync(`${dir}/obj-pivot-${id}.gba`,b);
    fs.writeFileSync(`${dir}/obj-pivot-${id}.expect`,[ROM+table,...sizes.flat(2)].join(" ")+"\n");
}
console.log("PASS two formula proven OBJ pivot pools and 10 mutations");
