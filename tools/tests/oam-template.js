"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../oam-template");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,start,init,flush,pad,swi,source] of [
    [0,0x240,0x340,0x410,0x480,0x550,0x700],[1,0x280,0x380,0x450,0x4c0,0x590,0x740]]){
    const b=Buffer.alloc(0x1000),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const ops=(p,words)=>words.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,to)=>{const x=to-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,at,v)=>{h(p,0x4800|(r<<8)|((at-((p+4)&~3))/4));w(at,v);};
    const dest=0x03004a00+id*0x800,count=0x02001080+id*0x80;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+start+1);
    bl(start,init);bl(start+4,pad);bl(start+8,flush);h(start+12,0x2768);h(start+14,0xe7fe);
    ops(init,[0xb570,0x0600,0x0609,0x0e0c,0x0e03,0x42a3,0xd20c,0,
        0,0x00d8,0x1980,0x6829,0x686a,0x6001,0x6042,0x1c58,0x0600,0x0e03,0x42a3,0xd3f4,
        0xbc70,0xbc01,0x4700]);
    lit(init+14,6,init+0x40,dest);lit(init+16,5,init+0x44,ROM+source);
    ops(flush,[0xb500,0,0,0x1850,0x7801,0x2001,0x4008,0x2800,0xd106,0x1c10,
        0x3038,0x21e0,0x04c9,0,0,0,0xbc01,0x4700]);
    lit(flush+2,2,flush+0x40,dest-56);lit(flush+4,1,flush+0x44,2);
    lit(flush+26,2,flush+0x48,0x04000100);bl(flush+28,swi);
    h(swi,0xdf0b);h(swi+2,0x4770);
    ops(pad,[0xb570,0xb081,0x200a,0x4669,0x7008,0]);
    lit(pad+10,4,pad+0x60,count);
    const q=pad+12;
    ops(q,[0x4669,0,0,0x6802,0x6843,0x7808,0x00c0,0x1940,0x6002,0x6043,
        0x7808,0x3001,0x7008,0x0600,0x0e00,0x7826,0x42b0,0xd3f2,0xb001,0xbc70,0xbc01,0x4700]);
    lit(q+2,5,pad+0x64,dest);lit(q+4,0,pad+0x68,ROM+source);
    const words=[id?0x2a08:0x10ab,0x41e8+id,0x2a42+id,0x4b83+id];
    words.forEach((v,i)=>h(source+2*i,v));
    const result=api.prepare(b);
    assert.equal(result.plans.length,1);assert.equal(result.sites.size,4);
    for(const mutation of [
        x=>x.writeUInt16LE(0x4800,init+14),x=>x.writeUInt32LE(0x0300a000,init+0x40),
        x=>x.writeUInt32LE(ROM+source+2,init+0x44),x=>x.writeUInt32LE(0x04000080,flush+0x48),
        x=>x.writeUInt16LE(0x21c0,flush+22),x=>x.writeUInt16LE(0x686b,init+24),
        x=>x.writeUInt16LE(0x0010,source),x=>x.writeUInt16LE(0xc2a4,source)]){
        const bad=Buffer.from(b);mutation(bad);assert.equal(api.prepare(bad).plans.length,0);
    }
    fs.writeFileSync(`${dir}/oam-template-${id}.gba`,b);
    fs.writeFileSync(`${dir}/oam-template-${id}.expect`,[dest,count,ROM+source,...words].join(" ")+"\n");
}
console.log("PASS two independently relocated OAM templates and 16 mutations");
