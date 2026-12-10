'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {closedPlans}=require('../crt-resource-audit');
for(const [n,src,dst] of [[0,0x2000,0x03000400],[1,0x2400,0x03000cbc]]){
    const b=fs.readFileSync(path.join(process.argv[2],`data-${n}.gba`));
    const p=0xa80+n*2,r=0xbc0+n*2,readPool=(p+0x100)&~3,resetPool=(r+0x60)&~3;
    const off=0x54,slot=dst+off,h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const literal=(p,q,v)=>{h(p,0x4b00|((q-((p+4)&~3))/4));w(q,v);};
    literal(p,readPool,slot);h(p+2,0x4699);
    [0x464a,0x6812,0x4291,0xd00d].forEach((x,i)=>h(p+52+2*i,x));
    [0x464a,0x201f,0x6811,0x17ca,0x4002,0x1852,0x1152].forEach((x,i)=>h(p+94+2*i,x));
    h(r,0x2201);literal(r+2,resetPool,slot);h(r+4,0x4252);h(r+6,0x601a);
    w(src+off,0xffffffff);w(src+off+4,0xffffffff);w(src+off+8,0xffffffff);
    const row=x=>closedPlans(x,true)[0].rows[0];
    const accepted=row(b);
    assert.equal(accepted.values[accepted.offsets.indexOf(off)],0xffffffff);
    assert.ok(!accepted.offsets.includes(off+4));assert.ok(!accepted.offsets.includes(off+8));
    for(const [at,value,wide] of [
        [p+56,0x4290,false],[p+98,0x6813,false],[p+12,0x4699,false],
        [r+6,0x605a,false],[resetPool,slot+4,true],[readPool,slot+1,true],
        [src+off,0x7fffffff,true],
    ]){
        const broken=Buffer.from(b);
        if(wide)broken.writeUInt32LE(value>>>0,at);else broken.writeUInt16LE(value,at);
        assert.ok(!row(broken).offsets.includes(off));
    }
}
console.log('PASS exact last-selection slot in two CRT relocations with fourteen invalid provenance mutations');
