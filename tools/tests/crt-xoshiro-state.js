'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {closedPlans}=require('../crt-resource-audit');
const sig=[0xb4f0,0x4e09,0xce1e,0x1908,0x2719,0x41f8,0x1840,0x0255,
    0x404b,0x4054,0x405a,0x4061,0x406b,0x2715,0x41fc,0x3e10,0xc61e,0xbcf0,0x4770];
for(const [n,src,dst] of [[0,0x2000,0x03000400],[1,0x2400,0x03000cbc]]){
    const b=fs.readFileSync(path.join(process.argv[2],`data-${n}.gba`)),a=0xa80+n*2,z=0xb40+n*2;
    const states=[[a,0x10,1,[0xdeadbeef,0,0,128]],[z,0x54,3,[9,0,1,0xffffffff]]];
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    for(const [pc,off,lane,seeds] of states){
        sig.forEach((op,i)=>h(pc+2*i,op));
        w(((pc+6)&~3)+36,dst+off+lane);
        seeds.forEach((seed,i)=>w(src+off+4*i,seed));
    }
    w(src+0x64,0xbeefdeca);
    const model=x=>closedPlans(x,true)[0].rows[0],row=model(b);
    const stateValues=(r,off)=>Array.from({length:4},(_,i)=>r.values[r.offsets.indexOf(off+4*i)]);
    assert.equal(row.partialData,true);
    for(const [,off,,seeds] of states)assert.deepEqual(stateValues(row,off),seeds);
    assert.ok(!row.offsets.includes(0x64));
    for(const [position,value,wide] of [
        [a+4,0xce0e,false], [a+32,0xc61f,false], [a+30,0x3e0f,false],
        [((a+6)&~3)+36,dst+0x6d,true], [((a+6)&~3)+36,dst-1,true],
    ]){
        const bad=Buffer.from(b);
        if(wide)bad.writeUInt32LE(value>>>0,position);else bad.writeUInt16LE(value,position);
        const m=model(bad);
        assert.ok(!m.offsets.includes(0x10));assert.deepEqual(stateValues(m,0x54),states[1][3]);
    }
}
console.log('PASS four exact guest words per xoshiro consumer in two banks; ten mask/count/interval negatives');
