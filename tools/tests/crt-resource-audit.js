"use strict";
const assert=require("node:assert/strict"), fs=require("node:fs");
const {audit,inspectFramePattern,closedPlans}=require("../crt-resource-audit");
const base=0x08000000;
function fixture(pc,at,src,dst){
    const b=Buffer.alloc(0x3000);
    const w=(p,...vals)=>vals.forEach((v,i)=>b.writeUInt32LE(v>>>0,p+4*i));
    const h=(p,...vals)=>vals.forEach((v,i)=>b.writeUInt16LE(v,p+2*i));
    w(0,0xea00007e);
    b[0xb2]=0x96;
    w(0x1d0,base+src,dst,0x8400001c,base+src+0x80,dst+0x80,0x85000008,0,0,0);
    w(0x200,0xe24f4038,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb,0xeafffffe);
    h(pc,0xb5f8,0,0,0x6834,0x682b,0x429c,0xd100,0xe004,0x2c04,0xd004,0,0x00e1,
        0x58ca,0x185b,0x685f,0,0x6811,0x681b,0x18c9,0x4b00,0x7910);
    const lit=(offset,r,p,value)=>{
        h(pc+offset,0x4800|r<<8|((p-((pc+offset+4)&~3))>>2));
        w(p,value);
    };
    lit(2,6,pc+0x60,dst+4);lit(4,5,pc+0x64,dst+8);
    lit(20,3,pc+0x68,base+at);lit(30,3,pc+0x6c,dst+12);
    w(src+4,4,4,6);
    for(const [i,row,n] of [[0,0x48,1],[1,0x30,3],[2,0x20,2]]){
        w(at+i*8,dst+row,n);
        for(let j=0;j<n;j++)w(src+row+8*j,26-2*i+j,2*i+j);
    }
    return b;
}
for(const [index,[pc,at,src,dst]] of [[0x500,0x1000,0x2000,0x03000400],[0x820,0x1600,0x2400,0x03000cbc]].entries()){
    const b=fixture(pc,at,src,dst), r=audit(b);
    assert.equal(r.regions.length,2);
    assert.equal(r.catalogs.length,1);
    const plans=closedPlans(b);
    assert.equal(plans.length,1);
    assert.equal(plans[0].rows.length,2);
    const unknown=Buffer.from(b);unknown.writeUInt32LE(1,src+0x54);
    assert.equal(audit(unknown).catalogs.length,1);
    assert.deepEqual(closedPlans(unknown),[]);
    const row=closedPlans(unknown,true)[0].rows[0];
    assert.equal(row.partialData,true);
    assert.equal(row.offsets.length,15);
    assert.equal(row.values[row.offsets.indexOf(0x4c)],0);
    assert.ok(!row.offsets.includes(0x54));
    const notZero=Buffer.from(b);notZero.writeUInt32LE(2,src+0x80);
    assert.equal(closedPlans(notZero)[0].rows[1].fillValue,2);
    const [c]=r.catalogs;
    assert.deepEqual([c.consumer,c.bank,c.source,c.entries,c.parts,c.begin,c.end,c.status],
        [base+pc+1,dst,base+src,3,6,dst+0x20,dst+0x50,"structurally-typed-not-emitted"]);
    assert.deepEqual(inspectFramePattern(b,r.regions,base+pc+1).rows.map(row=>row.parts),[
        [{duration:26,duty:0}],
        [{duration:24,duty:2},{duration:25,duty:3},{duration:26,duty:4}],
        [{duration:22,duty:4},{duration:23,duty:5}]
    ]);
    for(const [off,value] of [[0x204,0xe8a40007],[0x1d8,0xfc00001c],[0x1e0,dst+0x10],
        [at+8,dst+0x34],[at+20,0],[at+4,0xffffffff],[src+0x24,0x01000004],
        [src+0x20,0],[src+0x24,9],[src+4,3],[pc+0x68,base+src]]){
        const bad=Buffer.from(b);bad.writeUInt32LE(value>>>0,off);
        assert.equal(audit(bad).catalogs.length,0,off.toString(16));
    }
    if(process.argv[2]==="--partial-data"){
        const d=process.argv[3];
        fs.writeFileSync(`${d}/data-${index}.gba`,unknown);
        fs.writeFileSync(`${d}/data-${index}.expected`,dst+"\n");
    }else if(process.argv[2])fs.writeFileSync(process.argv[2],b);
}
console.log("PASS dos catálogos reubicados y 22 alteraciones rechazadas");
