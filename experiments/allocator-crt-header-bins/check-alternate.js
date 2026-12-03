"use strict";
// Synthetic allocator instruction blocks generated from explicit owner
// role relations and relocated targets. No ROM input required.
const assert=require("node:assert/strict");
const api=require("../../tools/thumb-gnu-startup-copy");
const ROM=0x08000000;
function sample(reloc,ram){
    const b=Buffer.alloc(0xe00),data=0x880+reloc,base=ram+16;
    const row={section:"data",layout:"devkitarm-heap-and-constructors",
        src:ROM+data,dst:ram,end:ram+1088,bytes:1088,site:ROM+0x130,link:ROM+0x115};
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    let pool=0x540+reloc;
    const lit=(p,r,v)=>{
        const disp=(pool-((p+4)&~3))/4;
        assert.ok(disp>=0&&disp<256&&Number.isInteger(disp));
        h(p,0x4800|(r<<8)|disp);w(pool,v);pool+=4;
    };
    const br=(p,t)=>h(p,0xe000|(((t-p-4)>>1)&2047));
    const cb=(p,t,c)=>h(p,0xd000|(c<<8)|(((t-p-4)>>1)&255));
    const bl=(p,t)=>{const n=t-p-4;h(p,0xf000|((n>>12)&2047));h(p+2,0xf800|((n>>1)&2047));};
    const growOwner=0x1a0+reloc,writer=0x214+reloc,shortGrow=0x228+reloc;
    const trimOwner=0x280+reloc,trim=0x2c0+reloc,grow=0x330+reloc;
    const bin=0x3f0+reloc,alt=0x438+reloc,next=0x454+reloc;
    lit(growOwner,2,base);lit(growOwner+2,3,0x03000420);
    seq(growOwner+4,[0x9200,0x681b,0x6812,0x18e3,0x3201,0xd100]);br(growOwner+16,shortGrow);
    lit(growOwner+18,2,4096+15);
    seq(growOwner+20,[0x189b,0x0b1b,0x031b,0x469a,0x4651,0x4648]);bl(growOwner+32,grow);
    seq(growOwner+36,[0x4680,0x1c43,0xd100]);br(growOwner+42,growOwner+90);
    seq(growOwner+44,[0x465b,0x18fb,0x4283,0xd900]);br(growOwner+52,growOwner+90);
    lit(growOwner+54,2,0x03000344);
    seq(growOwner+56,[0x6811,0x4451,0x9201,0x6011,0x4283,0xd100]);br(growOwner+68,growOwner+90);
    seq(growOwner+70,[0x9a00,0x6812,0x3201,0xd100]);br(growOwner+78,writer);
    seq(writer,[0x4642,0x9b00,0x601a]);br(writer+6,growOwner+90);
    seq(shortGrow,[0x3310,0x469a]);br(shortGrow+4,growOwner+28);
    lit(grow,2,0x03000410);lit(grow+10,3,0x03000414);
    seq(grow+2,[0x4684,0x6810,0x2800,0xd010]);
    seq(grow+12,[0x681b,0x2b00,0xd00a,0x1841,0x4299,0xd801,0x6011,0x4770,
        0x230c,0x4662,0x2001,0x6013,0x4240,0xe7f8]);
    lit(trimOwner,3,base+4);seq(trimOwner+2,[0x681b,0x6081,0x4293]);
    cb(trimOwner+8,trimOwner+24,8);lit(trimOwner+10,3,0x03000420);
    seq(trimOwner+12,[0x4640,0x6819]);bl(trimOwner+16,trim);br(trimOwner+20,trimOwner+24);
    seq(trim,[0xb5f0,0x46c6,0xb500,0x4688,0x0006]);bl(trim+10,trimOwner+24);
    lit(trim+14,7,base+8);seq(trim+16,[0x68bb,0x685d,0x2303,0x439d]);lit(trim+24,3,4096-17);
    seq(trim+26,[0x18ec,0x4643,0x1ae4,0x2380,0x0b24,0x3c01,0x0324,0x015b,0x429c,0xdb07,0x2100,0x0030]);
    bl(trim+50,grow);
    seq(bin-6,[0x2410,0x2318,0x2102]);lit(bin,5,base+8);
    seq(bin+2,[0x18eb,0x001a,0x685f,0x3a08,0x4297,0xd100]);br(bin+14,alt);
    seq(bin+16,[0x2203,0x687b,0x68b9,0x4393,0x68fa,0x60ca,0x6091]);
    seq(alt,[0x68df,0x3102,0x42bb,0xd100]);br(alt+8,next);br(alt+10,bin+16);
    seq(next,[0x002a,0x692f,0x3208,0x4297,0xd100]);
    w(data+16,0xffffffff);w(data+20,128<<10);
    for(let i=0;i<258;i++)w(data+24+4*i,i<2?0:base+8+8*((i-2)>>>1));
    return {b,row,base,data,growOwner,trimOwner,writer,bin,alt,next};
}
for(const [shift,ram] of [[0,0x03002000],[0x20,0x03003000]]){
    const {b,row,base,data,growOwner,trimOwner,writer,bin,alt,next}=sample(shift,ram);
    const f=(b,opts={header:true,bins:true})=>api.alternateNewlibOwners(b,row,opts);
    const all=f(b);
    assert.deepEqual(all.map(p=>[p.kind,p.dst,p.end-p.dst]),[
        ["newlibAllocatorHeader",base,8],["newlibMallocBins",base+8,1032]]);
    assert.deepEqual(f(b,{header:true}),[all[0]]);
    assert.deepEqual(f(b,{bins:true}),[all[1]]);
    assert.deepEqual(f(b,{}),[]);
    for(const [p,v,n] of [[data+16,0,4],[data+20,0x21000,4],[growOwner+74,0x3202,2],
            [writer+4,0x605a,2],[trimOwner+4,0x60c1,2],[trimOwner+8,0xd800,2]]){
        const bad=Buffer.from(b);bad.writeUIntLE(v,p,n);assert.deepEqual(f(bad),[all[1]]);
    }
    for(const [p,v,n] of [[data+24,0xaa,4],[data+24+1028,0,4],
            [bin+20,0x68b8,2],[alt+4,0x42ba,2],[next+2,0x69af,2]]){
        const bad=Buffer.from(b);bad.writeUIntLE(v,p,n);assert.deepEqual(f(bad),[all[0]]);
    }
}
console.log("PASS two independently relocated Newlib headers and 516-word bins; owner evidence negatives isolated");
const {b,row,data}=sample(0,0x03003000);
const owners=api.alternateNewlibOwners(b,row,{header:true,bins:true});
for(const [opcode,count,remaining] of [[0x9200,1024,"newlibMallocBins"],
    [0x4293,2048,"newlibMallocBins"],[0x18eb,1024,"newlibAllocatorHeader"]]){
    const junk=Buffer.alloc(count*2);
    for(let i=0;i<junk.length;i+=2)junk.writeUInt16LE(opcode,i);
    const shifted=Buffer.concat([b.subarray(0,data),junk,b.subarray(data)]);
    assert.deepEqual(api.alternateNewlibOwners(shifted,{...row,src:row.src+junk.length},
        {header:true,bins:true}).map(p=>p.kind),[remaining]);
}
for(const o of owners){
    const accept=new Function("R",`return ${api.guard([o]).slice(3).split("){R[0]")[0]}`);
    const make=off=>{const a=[];a[1]=o.src+off;a[2]=o.dst+off;a[3]=o.copyEnd-a[2];a[4]=o.copyEnd;a[14]=o.link;return a;};
    assert.equal(accept(make(0)),true);
    assert.equal(accept(make(o.end-o.dst-4)),true);
    assert.equal(accept(make(o.end-o.dst)),false);
}
console.log("PASS separate scan exhaustion and first/last/exclusive-end guards");
