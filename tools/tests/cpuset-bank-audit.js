"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),api=require("../cpuset-bank-audit");
const ROM=0x08000000;
for(const [id,copy,wrapper,src,dest] of [[0,0x220,0x340,0x400,0x03002100],[1,0x260,0x200,0x500,0x03002c00]]){
    const b=Buffer.alloc(2048),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    let pool=copy+24;
    const literal=(p,rd,value)=>{
        h(p,0x4800|(rd<<8)|((pool-((p+4)&~3))/4));
        w(pool,value);pool+=4;
    };
    literal(copy-12,0,ROM+src+1);
    h(copy-10,0x2102);h(copy-8,0x4249);h(copy-6,0x4008);
    literal(copy-4,1,dest);literal(copy-2,2,0x04000008);
    const d=wrapper-copy-4;
    h(copy,0xf000|((d>>12)&2047));h(copy+2,0xf800|((d>>1)&2047));
    h(wrapper,0xdf0b);h(wrapper+2,0x4770);
    // Scope: a Thumb conditional path returns; the other invokes an
    // ARM leaf through ADR + BX and reads exactly one data word.
    h(src,0x2800);h(src+2,0xd001);h(src+4,0xa102);h(src+6,0x4708);
    h(src+8,0x4770);
    w(src+16,0xe59f0000);w(src+20,0xe12fff1e);w(src+24,0x02023456);
    const plan=api.inspect(b,copy);
    assert.deepEqual(plan,{source:ROM+src,dest,bytes:32,control:0x04000008,
        call:ROM+copy,link:ROM+copy+5,wrapper:ROM+wrapper});
    const result=api.classify(b,plan);
    assert.deepEqual(result.entries,[dest+1,dest+9,dest+16]);
    assert.deepEqual(result.stateChanges,[dest+6]);
    assert.deepEqual(result.findings,[]);
    assert.equal(result.reachableCodeBytes,18);
    assert.equal(result.literalBytes,4);
    assert.equal(result.unclassifiedBytes,10);
    assert.equal(api.audit(b).length,1);
    for(const alter of [
        x=>x.writeUInt16LE(0x4248,copy-8),
        x=>x.writeUInt16LE(0x4778,wrapper+2),
        x=>x.writeUInt32LE(0x05000008,copy+32),
        x=>x.writeUInt32LE(0x03007ff8,copy+28),
        x=>x.writeUInt32LE(ROM+src,copy+24),
    ]){
        const bad=Buffer.from(b);alter(bad);assert.equal(api.inspect(bad,copy),null);
    }
    const bad=Buffer.from(b);bad.writeUInt16LE(0x4710,src+6);
    assert.deepEqual(api.classify(bad,plan).unresolved,[dest+7]);
    const both=Buffer.from(b);
    both.writeUInt32LE(0xe28f0001,src+16);both.writeUInt32LE(0xe12fff10,src+20);
    both.writeUInt16LE(0x4770,src+24);
    const returnThumb=api.classify(both,plan);
    assert.deepEqual(returnThumb.stateChanges,[dest+6,dest+20]);
    assert.deepEqual(returnThumb.entries,[dest+1,dest+9,dest+16,dest+25]);
    assert.deepEqual(returnThumb.findings,[]);
    assert.equal(api.installable(b).length,1);
    if(process.argv[2]){
        const ret=copy+14;
        w(0,0xea00002e);b[0xb2]=0x96;
        w(0xc0,0xe59f0000);w(0xc4,0xe12fff10);w(0xc8,ROM+copy-11);
        litCaller();
        function litCaller(){
            literal(copy+4,3,ROM+ret+1);h(copy+6,0x469e);
            literal(copy+8,4,dest+1);h(copy+10,0x2001);h(copy+12,0x4720);
            h(ret,0x2749);h(ret+2,0xe7fe);
        }
        fs.writeFileSync(`${process.argv[2]}/cpuset-bank-${id}.gba`,b);
        fs.writeFileSync(`${process.argv[2]}/cpuset-bank-${id}.expect`,dest+"\n");
    }
}
console.log("PASS dos productores CpuSet, ARM/Thumb, literales y límites");
