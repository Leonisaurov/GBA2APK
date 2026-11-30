"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),layout=require("../sprite-layout"),
    animations=require("../sprite-animations");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,tpl,fn,newEntry] of [[0,0xa00,0x900,0x220],[1,0xb40,0x990,0x240]]){
    const b=fs.readFileSync(`${dir}/sprite-layout-${id}.gba`),h=(p,v)=>b.writeUInt16LE(v,p),
        w=(p,v)=>b.writeUInt32LE(v>>>0,p),seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const table=tpl+0x50,a=tpl+0x24+4,b0=tpl+0x38,tag=0x00eb;
    // Separate command streams with a finite frame/end and a repeat/back-jump.
    w(tpl+8,ROM+table);w(tpl+16,ROM+tpl+0x5c);w(tpl+0x5c,ROM+tpl+0x60);w(tpl+0x60,32767);
    // Place streams in open space; do not overwrite the OAM descriptor.
    const one=a+4,two=b0;
    w(table,ROM+one);w(table+4,ROM+two);w(table+8,0);
    w(one,(tag<<16)|id+19);w(one+4,65535);
    w(two,65533|(3<<16));w(two+4,37);w(two+8,65534);
    w(0x208,ROM+newEntry+1);
    const delta=fn-newEntry-4;
    seq(newEntry,[0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047),0x277f,0xe7fe]);
    seq(fn,[0xb500,0x1c03,0x303f,0x7801,0x2040,0x4008,0x2800,0xd01d,0x1c18,0x302a,0x7801,0x6898,
        0x0089,0x1809,0x1c18,0x302b,0x7800,0x6809,0x0080,0x1840,0x8802,0x2100,0x5e40,0x2800,
        0xbc08,0x4718]);
    seq(fn+76,[0xbc08,0x4718]);
    const check=x=>animations.prepare(x,layout.prepare(x).plans),out=check(b);
    assert.equal(out.sites.size,3);assert.equal(out.pointers.size,2);assert.equal(out.frames.size,5);
    for(const put of [
        x=>x.writeUInt16LE(0x6849,fn+34),x=>x.writeUInt16LE(0x5e48,fn+44),
        x=>x.writeUInt32LE(ROM+one+1,table),x=>x.writeUInt32LE(ROM+tpl,table),
        x=>x.writeUInt16LE(1024,one),x=>x.writeUInt16LE(256,one+2),
        x=>x.writeUInt32LE(0x0001ffff,one+4)
    ]){const bad=Buffer.from(b);put(bad);assert.equal(check(bad).sites.size,0);}
    for(const x of [0x0000fffd,0x0100fffd,0x0004fffe]){
        const bad=Buffer.from(b);bad.writeUInt32LE(x,two);assert.equal(check(bad).pointers.size,1);
    }
    fs.writeFileSync(`${dir}/sprite-animations-${id}.gba`,b);
    fs.writeFileSync(`${dir}/sprite-animations-${id}.expect`,[ROM+table,ROM+one,ROM+two,id+19,tag].join(" ")+"\n");
}
console.log("PASS two typed sprite animation stream families and 20 mutations");
