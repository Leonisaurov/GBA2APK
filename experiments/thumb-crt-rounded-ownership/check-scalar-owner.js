"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const api=require("../../tools/thumb-gnu-startup-copy");
const rom=0x08000000,site=0x080001f0,dst=0x03001440;
for(const [reloc,max] of [[0,67],[0x40,91]]){
    const a=0x150+reloc,writer=0x190+reloc,reader=0x250+reloc,src=0x500+reloc;
    const b=Buffer.alloc(0x900),layout={section:"data",layout:"devkitarm-heap-and-constructors",
        site:site+reloc,link:rom+a+11,src:rom+src,dst,end:dst+12,bytes:12};
    const w=(p,v)=>b.writeUInt32LE(v,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const lit=(p,r,cell,value)=>{const disp=(cell-((p+4)&~3))/4;assert.ok(disp>=0&&disp<256&&Number.isInteger(disp));h(p,0x4800|(r<<8)|disp);w(cell,value);};
    const bl=(at,to)=>{const n=to-at-4;h(at,0xf000|((n>>12)&2047));h(at+2,0xf800|((n>>1)&2047));};
    lit(a-18,1,a+0x28,dst);lit(a+2,2,a+0x2c,dst);
    seq(writer,[0xb510,0,0x2800|max,0xdd06,0x2000|max,0x6010,0,0,
        0xbc10,0xbc01,0x4700,0x43c3,0x17db,0x4018,0xe7f5]);
    lit(writer+2,2,writer+64,dst);bl(writer+12,reader);
    seq(reader,[0,0x681b,0xb5f0,0x2b00,0xdd1a,0x00d8,0x1ac0,0x0080,0x0001,
        0x3900|max,0x2800|max,0xdd08]);
    lit(reader,3,reader+64,dst);
    w(src,max);w(src+4,0xf12ad4f0);w(src+8,0x0d1bf47e);
    const row=api.scalarGainWord(b,layout);
    assert.deepEqual(row,{site:layout.site,link:layout.link,src:layout.src,dst,end:dst+4,
        copyEnd:layout.end,kind:"boundedMutableGain",cap:max});
    const guard=api.guard([row]).split("){R[0]")[0].slice(3);
    const accepts=new Function("R",`return ${guard}`);
    const regs=[];regs[1]=layout.src;regs[2]=dst;regs[3]=12;regs[4]=layout.end;regs[14]=layout.link;
    assert.equal(accepts(regs),true);
    for(const r of [1,2,3,4,14]){
        const bad=regs.slice();bad[r]+=4;
        assert.equal(accepts(bad),false);
    }
    const cursor=regs.slice();cursor[1]+=4;cursor[2]+=4;cursor[3]-=4;
    assert.equal(accepts(cursor),false,"matching next cursor must not license the neighboring scalar");
    for(const mutate of [
        x=>x.writeUInt32LE(max-1,src),
        x=>x.writeUInt16LE(0x6810,writer+10),
        x=>x.writeUInt16LE(0xdd05,writer+6),
        x=>x.writeUInt16LE(0x4008,writer+26),
        x=>x.writeUInt16LE(0x689b,reader+2),
        x=>x.writeUInt16LE(0x00d0,reader+10),
        x=>x.writeUInt32LE(dst+1,reader+64),
        x=>x.writeUInt32LE(dst,reader+72),
        x=>x.writeUInt32LE(dst+3,reader+76),
        x=>{x.writeUInt16LE(0x4e05,reader+40);x.writeUInt32LE(dst,reader+64);}
    ]){
        const bad=Buffer.from(b);mutate(bad);
        assert.equal(api.scalarGainWord(bad,layout),null);
    }
    assert.equal(api.scalarGainWord(b,{...layout,dst:0x03009440,end:0x0300944c}),null);
    assert.equal(api.scalarGainWord(b,{...layout,src:rom+b.length-4}),null);
    assert.equal(api.scalarGainWord(b,{...layout,src:rom+src+1}),null);
    const d=process.argv[2];
    if(d)api.emitJava(d+"/"+reloc,[row]);
}
console.log("PASS relocated scalar owner, initialized value derived from clamp, no retained neighbor, guard and proof negatives");
