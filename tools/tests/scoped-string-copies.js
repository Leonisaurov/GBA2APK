"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),dir=process.argv[2],ROM=0x08000000;
const {armReferenceCopyBody,scopedStringCopies}=require("../bounded-scalar-fields");
for(const [id,entry,veneer,arm,pool,source,textStart,n,disp,originDelta] of [
    [0,0x244,0x360,0x400,0x580,0x640,0x800,14,64,28],
    [1,0x2b2,0x390,0x450,0x5d0,0x6c0,0x900,17,92,60],
    [2,0x250,0x378,0x400,0x584,0x680,0xa00,136,0,0],
]){
    const b=Buffer.alloc(id===2?0x1800:0xd00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const lit=(p,r,q)=>h(p,0x4800|r<<8|(q-((p+4)&~3))/4);
    const call=(p,t)=>{const d=t-p-4;h(p,0xf000|(d>>12&2047));h(p+2,0xf800|(d>>1&2047));};
    const words=armReferenceCopyBody(),wrapper=arm+4*(words.length-4),other=entry+0x40;
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59fc000);w(0x204,0xe12fff1c);w(0x208,ROM+entry+1);
    h(entry,0x2800);h(entry+2,0xd100|(other-entry-6)/2);
    let p=entry+4;
    if(id===2){
        h(p,0x2288);h(p+2,0xb410);lit(p+4,4,pool+8);w(pool+8,0);
        h(p+6,0x44a5);h(p+8,0x4668);lit(p+10,1,pool);h(p+12,0x0092);
    }else if(id){
        lit(p,3,pool);h(p+2,0x469b);h(p+4,0x4659);p+=4;
    }else lit(p,1,pool);
    w(pool,ROM+source-originDelta);
    if(id!==2){h(p+2,0x2200|4*n);h(p+4,0x3100|originDelta);h(p+6,0xa800|disp/4);}
    const cp=p+(id===2?14:8);call(cp,veneer);h(cp+4,0xe7fe);
    lit(other,1,pool+4);w(pool+4,ROM+source);
    h(other+2,0x2200|(id===2?136:4*n));h(other+4,0xa800|disp/4);
    if(id===2)h(other+6,0x0092);
    const op=other+(id===2?8:6);call(op,veneer);h(op+4,0xe7fe);
    h(veneer,0x4778);h(veneer+2,id?0xe7fd:0x46c0);w(veneer+4,0xe51ff004);w(veneer+8,ROM+wrapper);
    words.forEach((v,i)=>w(arm+4*i,v));
    b.fill(0x9a,source-originDelta,source);
    const pointers=[];
    for(let i=0;i<n;i++){
        const empty=id===2&&i%3===0,addr=empty?textStart-4:textStart+i*24;
        if(!empty)b.write("Label "+id+"/"+i,addr,"ascii");
        w(source+4*i,ROM+addr);pointers.push(ROM+addr);
    }
    const result=scopedStringCopies(b,[]);
    assert.equal(result.copies.length,1);
    assert.deepEqual(result.copies[0].words,pointers);
    assert.equal(result.copies[0].returnLink,ROM+cp+5);
    for(const mutate of [
        x=>x.writeUInt32LE(0xe1a00000,arm+0x48), // different burst
        x=>x.writeUInt16LE(id===2?0x0352:0x2201,id===2?p+12:p+2), // invalid byte count
        x=>x.writeUInt32LE(0x02004000,source+12), // not a typed pointer
        x=>x.writeUInt16LE(0x2000,id===2?p+8:p+6), // destination no longer the caller stack
        x=>x.writeUInt32LE(ROM+arm,veneer+8), // bypasses wrapper proof
    ]){
        const bad=Buffer.from(b);mutate(bad);assert.equal(scopedStringCopies(bad,[]).copies.length,0);
    }
    if(id===1){
        const corruptHigh=Buffer.from(b);corruptHigh.writeUInt16LE(0x460b,p);
        assert.equal(scopedStringCopies(corruptHigh,[]).copies.length,0);
    }
    if(id===2){
        const clobberedSize=Buffer.from(b);clobberedSize.writeUInt16LE(0x463a,p+4);
        assert.equal(scopedStringCopies(clobberedSize,[]).copies.length,0);
        const allEmpty=Buffer.from(b);for(let i=0;i<n;i++)allEmpty.writeUInt32LE(ROM+textStart-4,source+4*i);
        assert.equal(scopedStringCopies(allEmpty,[]).copies.length,0);
        const invalidEmpty=Buffer.from(b);invalidEmpty[textStart-4]=0xff;
        assert.equal(scopedStringCopies(invalidEmpty,[]).copies.length,0);
    }
    fs.writeFileSync(dir+"/scoped-string-"+id+".gba",b);
    fs.writeFileSync(dir+"/scoped-string-"+id+".expected",[(id===2?0x03007000:0x03007f00)+disp,ROM+source,id,...pointers].join(" ")+"\n");
}
console.log("PASS three ABI call shapes into a verified ARM copy and nineteen structurally rejected variants");
