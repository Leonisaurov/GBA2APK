'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const crt=require('../crt-resource-audit'),{classify}=require('../cpuset-bank-audit');
const d=process.argv[2];
const op=[
    0xe3a00301,0xe5b01200,0xe0011821,0xe2612000,0xe0011002,0xe1c010b2,
    0xe5302208,0xe1822001,0xe0c020b8,0xe3a00409,0xe38008af,0xe0020190,
    0xe1a02e22,0xe28f3030,0xe7933102,0xe3530000,0x012fff1e,0xe14f2000,
    0xe321f09f,0xe92d4004,0xe1a00001,0xe1a0e00f,0xe12fff13,0xe8bd4004,
    0xe321f092,0xe169f002,0xe12fff1e,
];
for(const [handlerOffset,publisher,vector] of [[0x120,0x600,0x03fffffc],[0x1a0,0x700,0x03007ffc]]){
    const b=fs.readFileSync(path.join(d,'mixed-0.gba')),
        source=0x1200,dest=0x03000100,handler=dest+handlerOffset,table=handler+0x6c;
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    op.forEach((v,i)=>w(source+handlerOffset+4*i,v));
    const lit=(p,reg,at,value)=>{
        w(at,value);h(p,0x4800|reg<<8|((at-((p+4)&~3))/4));
    };
    h(publisher,0x2300);lit(publisher+2,2,publisher+68,table);
    lit(publisher+4,1,publisher+72,0x04000208);h(publisher+6,0x800b);
    for(let i=0;i<16;i++)h(publisher+8+2*i,0x6013|i<<6);
    lit(publisher+56,3,publisher+76,handler);lit(publisher+58,2,publisher+80,vector);
    h(publisher+60,0x6013);
    const plan=x=>crt.closedPlans(x,true)[0].rows[0].bank;
    const accepted=plan(b),bx=handler+88;
    assert.equal(accepted.irqEntry,handler);
    assert.ok(accepted.entryPoints.includes(handler));
    assert.ok(accepted.instructions.some(x=>x.offset===handlerOffset+92&&!x.thumb));
    assert.ok(!accepted.instructions.some(x=>x.offset>=table-dest&&x.offset<table-dest+64));
    assert.ok(!accepted.guardedCalls.some(x=>x.offset===bx-dest)); // no fictitious callback
    const localized=classify(b,{...accepted,entryPoints:[handler]},true);
    assert.deepEqual(localized.findings,[]);
    assert.deepEqual(Array.from(localized.unresolved),[bx]);
    for(const [position,word,wide] of [
        [publisher+60,0x6012,false], [publisher+80,0x03fffff8,true],
        [publisher+68,table+4,true], [publisher+8,0x6053,false],
        [source+handlerOffset+36,0xe3a00408,true],
        [source+handlerOffset+0x6c,0x08000101,true],
    ]){
        const m=Buffer.from(b);
        if(wide)m.writeUInt32LE(word>>>0,position);else m.writeUInt16LE(word,position);
        assert.ok(!plan(m).entryPoints.includes(handler));
    }
}
console.log('PASS 2 relocated CRT IRQ publishers and 12 incompatible vector/table/body mutations');
