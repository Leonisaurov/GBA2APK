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
    }else if(process.argv[2]&&!process.argv[2].startsWith("--"))fs.writeFileSync(process.argv[2],b);
}
console.log("PASS dos catálogos reubicados y 22 alteraciones rechazadas");
for(const [id,src,dst,span,stride] of [[0,0x1800,0x03002580,52,104],[1,0x1c40,0x02001c00,80,80]]){
    const b=Buffer.alloc(0x3000),w=(p,...vals)=>vals.forEach((v,i)=>b.writeUInt32LE(v>>>0,p+4*i)),
        h=(p,...vals)=>vals.forEach((v,i)=>b.writeUInt16LE(v,p+2*i));
    w(0,0xea00007e);b[0xb2]=0x96;
    const bss=dst+0x180,slot=dst+12;
    w(0x1d0,base+src,dst,0x84000000|span/4,base+src+span,bss,0x85000100,0,0,0);
    w(0x200,0xe24f4038,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb,0xeafffffe);
    w(src+12,slot+4,0,bss,bss+stride,bss+2*stride);
    w(src+span-4,0x6e7f48d2+id); // this word is not authorized by the wrappers
    const wrappers=[0x500+id*0x112,0x620+id*0xe2];
    let sharedPool=0,secondCall=0;
    for(const [i,p] of wrappers.entries()){
        const pool=(p+24)&~3,target=0x850+i*0x64+id*0x80,call=p+8,delta=target-call-4;
        h(p,0xb510,0x4b00|((pool-((p+6)&~3))/4),1,0x6818,
            0xf000|(delta>>12&2047),0xf800|(delta>>1&2047),0xbc10,0xbc02,0x4708);
        h(target,0xb500,0xbd00);w(pool,slot);
        if(i){sharedPool=pool;secondCall=call;}
    }
    const [group]=closedPlans(b,true),row=group.rows[0];
    assert.deepEqual(row.offsets,[12,16,20,24,28]);
    assert.deepEqual(row.values,[slot+4,0,bss,bss+stride,bss+2*stride]);
    assert.equal(row.partialData,true);
    assert.equal(closedPlans(b).length,0);
    for(const edit of [
        x=>x.writeUInt32LE(slot+8,src+12),x=>x.writeUInt32LE(bss+2*stride+4,src+28),
        x=>x.writeUInt16LE(0x46c0,secondCall),x=>x.writeUInt32LE(dst,sharedPool),
        x=>x.writeUInt32LE(1,src+span)
    ]){
        const broken=Buffer.from(b);edit(broken);
        assert.equal(closedPlans(broken,true)[0].rows[0].unresolved,true);
    }
    if(process.argv[2]==="--reentrancy"){
        fs.writeFileSync(process.argv[3]+"/reent-"+id+".gba",b);
        fs.writeFileSync(process.argv[3]+"/reent-"+id+".expected",[dst,slot,span,bss,stride].join(" ")+"\n");
    }
}
console.log("PASS two independent reentrancy catalogs, explicit read widths and 10 invalid aliases or shapes rejected");
