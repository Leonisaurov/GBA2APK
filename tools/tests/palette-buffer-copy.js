"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../palette-buffer-copy");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,p,helper,wrap,from,num] of [[0,0x240,0x340,0x480,0x600,9],[1,0x2c0,0x410,0x570,0x700,160]]){
    const b=Buffer.alloc(0xa00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const bl=(p,to)=>{const x=to-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,reg,at,v)=>{h(p,0x4800|(reg<<8)|((at-((p+4)&~3))/4));w(at,v);};
    const a=0x02008400+id*0x1800,c=a+1024;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+p+1);
        const sizeSite=p+(id?6:4),linkSite=sizeSite+(id?4:2);
    lit(p,id?5:0,p+0x20,ROM+from);
    if(id)h(p+2,0x1c28);
    h(sizeSite-2,0x1c19);h(sizeSite,0x2200|(id?num:2*num));
    if(id)h(sizeSite+2,0x0052);
    bl(linkSite,helper);
    h(linkSite+4,0x2767);h(linkSite+6,0xe7fe);
    [0xb570,0x1c06,0x1c0c,0x1c15,0x0424,0x042d,0x0be4,0,0x1861,0x0c6d,0x1c2a,
        0,0,0,0x1824,0x1c30,0x1c21,0x1c2a,0,0,0xbc70,0xbc01,0x4700].forEach((v,i)=>h(helper+2*i,v));
    lit(helper+14,1,helper+0x40,a);lit(helper+26,0,helper+0x44,c);
    bl(helper+22,wrap);bl(helper+36,wrap);
    h(wrap,0xdf0b);h(wrap+2,0x4770);
    const palette=Array.from({length:num},(_,i)=>(i*0x545+0xbe+id)&0x7fff);
    palette.forEach((x,i)=>h(from+2*i,x));
    const plan=api.prepare(b);
    assert.equal(plan.plans.length,1);
    assert.equal(plan.plans[0][0].rows.size,1);
    for(const mut of [
        x=>x.writeUInt32LE(ROM+from+1,p+0x20),x=>x.writeUInt16LE(0x2001,sizeSite),
        x=>x.writeUInt16LE(0x2710,sizeSite),x=>x.writeUInt32LE(c+4,helper+0x44),
        x=>x.writeUInt32LE(0x04000000,helper+0x40),x=>x.writeUInt16LE(0xdf0c,wrap),
        x=>x.writeUInt16LE(0x8001,from+6),x=>x.writeUInt16LE(0x182c,helper+28),
        x=>x.writeUInt16LE(0x0d6d,helper+18)]){
        const bad=Buffer.from(b);mut(bad);assert.equal(api.prepare(bad).plans.length,0);
    }
    if(id)for(const [where,op] of [[p+2,0x1c20],[sizeSite+2,0x0292]]){
        const changed=Buffer.from(b);changed.writeUInt16LE(op,where);
        assert.equal(api.prepare(changed).plans.length,0);
    }
    fs.writeFileSync(`${dir}/palette-buffer-${id}.gba`,b);
    fs.writeFileSync(`${dir}/palette-buffer-${id}.expect`,[a,c,ROM+from,ROM+helper+27,...palette].join(" ")+"\n");
}
console.log("PASS two dual-buffer RGB15 paths and 20 rejecting mutations");
