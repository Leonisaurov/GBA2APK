"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../compressed-sprite-sheets");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,entry,fn,blit,wrap,src,book] of [
    [0,0x250,0x380,0x500,0x5a0,0x800,0x720],[1,0x2b0,0x410,0x5b0,0x680,0xa80,0x920]]){
    const b=Buffer.alloc(0x1000),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const ops=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const results=0x03005100+id*0x200,scratch=0x02010000+id*0x8400,count=id?1:3;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+entry+1);
    if(id){
        lit(entry,0,entry+0x40,ROM+book);bl(entry+2,fn);h(entry+6,0x276d);h(entry+8,0xe7fe);
        ops(fn,[0xb530,0xb082,0x1c04,0x1c0d,0x6820]);bl(fn+10,wrap);
    }else{
        ops(entry,[0x2500,0,0x1c20,0,0,0x3408,0x3501,0x2d02,0xd9f8,0x276d,0xe7fe]);
        lit(entry+2,4,entry+0x40,ROM+book);bl(entry+6,fn);
        ops(fn,[0xb530,0xb082,0x1c04,0x6820,0,0x1c29]);lit(fn+8,5,fn+0x50,scratch);bl(fn+12,wrap);
    }
    const after=fn+(id?14:16);
    ops(after,[0x9500,0x88e1,0x0409,0x88a0,0x4308,0x9001,0x4668,0,0,0xb002,0xbc30,0xbc02,0x4708]);
    bl(after+14,blit);h(wrap,0xdf11);h(wrap+2,0x4770);
    ops(blit,[0x6801,0x6842,0,0x0c14,0x00e4,0x191b,0x6810,0x6018,0x605a,0x4770]);
    h(blit+12,0x6808);
    lit(blit+4,3,blit+0x40,results);
    const rows=[];
    for(let i=0;i<count;i++){
        const from=src+i*0xc0,bytes=32*(i+1+id),tag=3+i;
        const colors=Array.from({length:bytes},(_,j)=>(5+13*j+23*i+id)&255);
        w(book+8*i,ROM+from);h(book+8*i+4,bytes);h(book+8*i+6,tag);w(from,(bytes<<8)|16);
        for(let d=0,k=from+4;d<bytes;d++){if(d%8===0)b[k++]=0;b[k++]=colors[d];}
        rows.push([tag,bytes,b.readInt8(from+5)&255,...colors.slice(1,4)]);
    }
    const a=api.prepare(b);
    assert.equal(a.plans.length,1);assert.equal(a.plans[0].rows.size,count);assert.equal(a.reads.size,3);
    for(const m of [
        x=>x.writeUInt16LE(33,book+4),x=>x.writeUInt16LE(65535,book+6),x=>x.writeUInt16LE(0xff3f,book+4),
        x=>x.writeUInt32LE(ROM+src+1,book),x=>x.writeUInt8(48,src),x=>x.writeUInt16LE(0xdf12,wrap),
        x=>x.writeUInt16LE(0x88e0,after+2),x=>x.writeUInt16LE(0x9000,after+10)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(api.prepare(bad).plans.length,0);}
    fs.writeFileSync(`${dir}/sprite-sheets-${id}.gba`,b);
    fs.writeFileSync(`${dir}/sprite-sheets-${id}.expect`,[id,results,scratch,ROM+book,...rows.flat()].join(" ")+"\n");
}
console.log("PASS loop and direct compressed sheet contracts plus 16 mutations");
