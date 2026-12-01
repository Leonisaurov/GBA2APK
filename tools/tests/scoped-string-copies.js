"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2],ROM=0x08000000;
const {armReferenceCopyBody,scopedStringCopies}=require("../bounded-scalar-fields");
for(const [id,entry,veneer,arm,pool,source,textStart,n,disp,originDelta] of [
    [0,0x244,0x360,0x400,0x580,0x640,0x800,14,64,28],
    [1,0x2b2,0x390,0x450,0x5d0,0x6c0,0x900,17,92,60],
]){
    const b=Buffer.alloc(0xd00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const lit=(p,r,q)=>h(p,0x4800|r<<8|(q-((p+4)&~3))/4);
    const call=(p,t)=>{const d=t-p-4;h(p,0xf000|(d>>12&2047));h(p+2,0xf800|(d>>1&2047));};
    const words=armReferenceCopyBody(),wrapper=arm+4*(words.length-4),other=entry+0x40;
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+entry+1);
    h(entry,0x2800);h(entry+2,0xd100|(other-entry-6)/2);
    let p=entry+4;
    if(id){
        lit(p,3,pool);h(p+2,0x469b);h(p+4,0x4659);p+=4;
    }else lit(p,1,pool);
    w(pool,ROM+source-originDelta);
    h(p+2,0x2200|4*n);h(p+4,0x3100|originDelta);h(p+6,0xa800|disp/4);
    call(p+8,veneer);h(p+12,0xe7fe);
    lit(other,1,pool+4);w(pool+4,ROM+source);
    h(other+2,0x2200|4*n);h(other+4,0xa800|disp/4);call(other+6,veneer);h(other+10,0xe7fe);
    h(veneer,0x4778);h(veneer+2,id?0xe7fd:0x46c0);w(veneer+4,0xe51ff004);w(veneer+8,ROM+wrapper);
    words.forEach((v,i)=>w(arm+4*i,v));
    b.fill(0x9a,source-originDelta,source);
    const pointers=[];
    for(let i=0;i<n;i++){const addr=textStart+i*24;b.write("Label "+id+"/"+i,addr,"ascii");w(source+4*i,ROM+addr);pointers.push(ROM+addr);}
    const result=scopedStringCopies(b,[]);
    assert.equal(result.copies.length,1);
    assert.deepEqual(result.copies[0].words,pointers);
    assert.equal(result.copies[0].returnLink,ROM+p+13);
    for(const mutate of [
        x=>x.writeUInt32LE(0xe1a00000,arm+0x48), // different burst
        x=>x.writeUInt16LE(0x2201,p+2), // size no longer word bounds
        x=>x.writeUInt32LE(0x02004000,source+12), // not a typed pointer
        x=>x.writeUInt16LE(0x2000,p+6), // destination no longer the caller stack
        x=>x.writeUInt32LE(ROM+arm,veneer+8), // bypasses wrapper proof
    ]){
        const bad=Buffer.from(b);mutate(bad);assert.equal(scopedStringCopies(bad,[]).copies.length,0);
    }
    if(id){
        const corruptHigh=Buffer.from(b);corruptHigh.writeUInt16LE(0x460b,p);
        assert.equal(scopedStringCopies(corruptHigh,[]).copies.length,0);
    }
    fs.writeFileSync(dir+"/scoped-string-"+id+".gba",b);
    fs.writeFileSync(dir+"/scoped-string-"+id+".expected",[0x03007f00+disp,ROM+source,id,...pointers].join(" ")+"\n");
}
console.log("PASS two ABI call shapes into a verified ARM copy and eleven structurally rejected variants");
