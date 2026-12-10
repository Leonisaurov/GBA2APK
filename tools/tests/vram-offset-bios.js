"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../bios-visual-lowering");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,p,wrap,s1,s2] of [[0,0x280,0x400,0x600,0x680],[1,0x2e0,0x46c,0x6a0,0x7a0]]){
    const b=Buffer.alloc(0xb00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const bl=(p,to)=>{const x=to-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,addr,v)=>{h(p,0x4800|(r<<8)|((addr-((p+4)&~3))/4));w(addr,v);};
    const one=[0x1041+id,0x2345,0x7000+id],two=[0x475e,0x2f34+id,0x5e1b,0x6030];
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+p+1);
    h(p,0xb500);h(p+2,0x1c0c);h(p+4,0x1c03);
    lit(p+6,0,p+0x40,ROM+s1);
    [0x26c0,0x04f6,0x199b,0x1c19].forEach((v,i)=>h(p+8+2*i,v));
    const first=p+16,second=p+26;
    bl(first,wrap);
    lit(p+20,0,p+0x44,ROM+s2);
    h(p+22,0x19a4);h(p+24,0x1c21);bl(second,wrap);
    h(p+30,0x276b);h(p+32,0xe7fe);
    h(wrap,0xdf12);h(wrap+2,0x4770);
    const lz=(at,values)=>{w(at,(2*values.length<<8)|16);b[at+4]=0;values.forEach((v,i)=>h(at+5+2*i,v));};
    lz(s1,one);lz(s2,two);
    const result=api.veneers(b).get(2*wrap+1).rows;
    assert.deepEqual(result.map(x=>[x.plan.offsetReg,x.plan.source,x.link]),[[3,ROM+s1,ROM+first+5],[4,ROM+s2,ROM+second+5]]);
    for(const mut of [
        x=>x.writeUInt16LE(0x2650,p+8),x=>x.writeUInt16LE(0x04b6,p+10),
        x=>x.writeUInt16LE(0x19db,p+12),x=>x.writeUInt32LE(ROM+s1+1,p+0x40),
        x=>x.writeUInt16LE(0xdf11,wrap),x=>x.writeUInt32LE(0x710,s1),
        x=>x.writeUInt16LE(0xf806,first+2),x=>x.writeUInt16LE(0x19a5,p+22)
    ]){
        const bad=Buffer.from(b);mut(bad);
        assert.ok([...(api.veneers(bad).values())].flatMap(x=>x.rows).filter(r=>r.plan.vramOffset).length<2);
    }
    fs.writeFileSync(`${dir}/vram-offset-${id}.gba`,b);
    fs.writeFileSync(`${dir}/vram-offset-${id}.expect`,[ROM+s1,ROM+s2,one.length,...one,...two].join(" ")+"\n");
}
console.log("PASS two bounded VRAM-relative BIOS call pairs and 16 mutations");
