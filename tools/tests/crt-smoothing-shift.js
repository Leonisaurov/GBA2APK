"use strict";
const assert=require("node:assert/strict"),{closedPlans}=require("../crt-resource-audit");
const ROM=0x08000000;

for(const variant of [0,1]){
    const rom=Buffer.alloc(0x1700),entry=0x180,table=0x200,src=0x1400+0x80*variant,dst=0x03000400+0x2ec*variant,
        off=0x24+0xc*variant,slot=dst+off,count=0x02003100+8*variant,
        p=0x420+0x112*variant,pool=(p+0x114)&~3,r=0x860+0x122*variant,writerPool=(r+0x50)&~3,
        initial=variant?5:2;
    const w=(at,...words)=>words.forEach((v,i)=>rom.writeUInt32LE(v>>>0,at+4*i));
    const h=(at,...ops)=>ops.forEach((v,i)=>rom.writeUInt16LE(v,at+2*i));
    const lit=(at,rd,q,v)=>{
        const n=(q-((at+4)&~3))/4;
        assert(Number.isInteger(n)&&n>=0&&n<=255);
        h(at,0x4800|rd<<8|n);w(q,v);
    };
    w(0,0xea000000|((entry-8)>>2));rom[0xb2]=0x96;
    w(entry,0xe28f4078,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb,0xeafffffe);
    w(table,ROM+src,dst,0x84000020,0,0,0);
    w(src+off-4,initial,initial,initial); // same value next door is not evidence
    lit(p-2,3,pool,slot-8);
    h(p,0x689d,0x6a83,0xb095,0x9306,0x6a43,0x9304,0x6d43,0x9301,0x6a03,0x9307,0x6d03,0x4699,
        0x69c3,0x9309,0x6cc3,0x4698,0x6983,0x9308,0x6c83,0x469c,0x6943,0x9305,0x6c43,0x930b,
        0x6903,0x930a,0x68c3,0x469b,0x6d84,0x6883,0x4659,0x469a,0x46a3,0x464c,0x6b83,0x6c07,0x6bc6,
        0x9300,0x6b43,0x6842,0x9303,0x9402,0x46b1,0x4654);
    lit(p+0x58,3,pool+4,0x03000500);
    h(p+0x5a,0x46ba,0x3030,0x4647,0xe00e);
    h(p+0x80,0x6b46,0x46b0,0x960c,0x6806,0x4442,0x46b0,0x9e00,0x4442,0x46b0,0x4442,0x0fd6,0x46b0,
        0x4442,0x1052,0x4690,0x4646,0x681a,0x1ab2,0x0016,0x412e,0x1b92,0x601a);
    lit(r,2,writerPool,count);
    h(r+2,0x6813,0x2b00,0xd006,0x3b01,0x6013,0x2b00,0xd102,0x2200|initial);
    lit(r+18,3,writerPool+4,slot);
    h(r+20,0x601a,0x4770);
    const row=b=>closedPlans(b,true)[0]?.rows[0];
    assert.equal(row(rom).partialData,true);
    assert.deepEqual(row(rom).offsets,[off]);
    assert.deepEqual(row(rom).values,[initial]);
    for(const [at,value,width] of [
        [p,0x889d,2], // halfword is not this word consumer
        [p+2,0x2505,2], // clobbered count
        [p+0x60,0xe00f,2], // skips tested loop entry
        [p+0xa6,0x4126,2], // ASR uses a different count
        [r+16,0x2200|initial+1,2], // reset/default disagreement
        [r+14,0xd002,2], // wrong countdown condition
        [writerPool+4,slot+4,4], // writer sets a distinct field
        [writerPool,slot,4], // countdown aliases the result
        [pool,slot-7,4], // unaligned record
        [src+off,32,4], // not a bounded scalar
    ]){
        const altered=Buffer.from(rom);
        if(width===2)altered.writeUInt16LE(value,at);
        else altered.writeUInt32LE(value>>>0,at);
        assert(!row(altered)?.offsets?.includes(off),`layout ${variant}, mutation at ${at.toString(16)}`);
    }
}
console.log("PASS two relocated CRT smoothing shift settings with 20 rejected mutations and unchanged neighbors");
