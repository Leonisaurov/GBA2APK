"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,dir=process.argv[2];
const crt=require("../crt-resource-audit"),inspect=require("../packed-tile-pair-copy").packedTilePairCopy;
for(const [id,boot,bank,dest,fn,v,offset,rows] of [
    [0,0x240,0xb00,0x03001800,0x4c0,0x742&~3,0xa4,3],[1,0x2b0,0xc00,0x02001700,0x557&~1,0x860,0xc0,5],
]){
    const src1=0x1200,src2=0x1270,b=Buffer.alloc(0x2000),obj=0x02005280,stop=offset+68*rows,
        table=boot+0x80,pool=boot+0xb0,main=fn-32,refs=(fn+0x94)&~3;
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),seq=(p,...v)=>v.forEach((n,i)=>h(p+2*i,n));
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(p,r,at,val)=>{h(p,0x4800|r<<8|((at-((p+4)&~3))>>2));w(at,val);};
    w(0,0xea000000|((boot-8)>>2));b[0xb2]=0x96;
    [0xe28f4078,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb].forEach((x,i)=>w(boot+4*i,x));
    w(boot+20,0xe59f2000|(pool-boot-28));w(boot+24,0xe12fff12);w(pool,(ROM+main)|1);
    const code=[0xe2522002,0xa0d130b2,0xa0c030b2,0xcafffffb,0x012fff1e,0xe2922002,0x15d13000,0x15c03000,0xe12fff1e];
    [ROM+bank,dest,0x84000000|code.length,0,0,0].forEach((x,i)=>w(table+4*i,x));
    code.forEach((x,i)=>w(bank+4*i,x));w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,dest);
    lit(main,0,refs+16,obj);bl(main+2,fn);h(main+6,0xe7fe);
    seq(fn,0,0xb5f0,0x46c6,0x18c4,0,0x18c5,0,0x2600,0x4698,0xb500,0,
         0x0020,0x2220,0x4641,0x3840,0,0,0x0020,0x2220,0x0039,0x3820,0,0,
         0x7026,0x3444,0x42ac,0xd1ef,0xbc80,0x46b8,0xbcf0,0xbc01,0x4700);
    for(const [i,[p,r,k]] of [[fn,3,offset],[fn+8,3,stop],[fn+12,3,ROM+src1],[fn+20,7,ROM+src2]].entries())
        lit(p,r,refs+i*4,k);
    bl(fn+30,v);bl(fn+42,v);
    const patterned=(which,i)=>(((i+which+id)%5)<<4)|((3*i+which+id)%6);
    for(let j=0;j<32;j++){b[src1+j]=patterned(0,j);b[src2+j]=patterned(1,j);}
    const banks=x=>crt.closedPlans(x,true).flatMap(g=>g.rows.flatMap(r=>r.bank?[r.bank]:[]));
    const proof=x=>inspect(x,banks(x));
    assert.deepEqual(proof(b).plans,[{address:ROM+fn,entry:dest,records:rows,start:offset,stop,sources:[ROM+src1,ROM+src2]}]);
    for(const mutate of [
        x=>x.writeUInt8(0x87,src1),x=>x.fill(0,src2,src2+32),x=>x.writeUInt32LE(ROM+src1,refs+12),
        x=>x.writeUInt32LE(stop-4,refs+4),x=>x.writeUInt16LE(0x3440,fn+48),x=>x.writeUInt16LE(0x2221,fn+36),
        x=>x.writeUInt32LE(dest+4,v+8),x=>x.writeUInt32LE(0xa0d130b4,bank+4),
    ]){const x=Buffer.from(b);mutate(x);assert.equal(proof(x).plans.length,0);}
    fs.writeFileSync(`${dir}/packed-tiles-${id}.gba`,b);
    fs.writeFileSync(`${dir}/packed-tiles-${id}.expect`,[obj,offset,rows,ROM+src1,ROM+src2,ROM+main+6,id,dest,ROM+fn+34|1].join(" ")+"\n");
    const attached=Buffer.from(b);attached.writeUInt32LE(ROM+bank,v+8);
    fs.writeFileSync(`${dir}/packed-tiles-${id}.ref`,attached);
}
console.log("PASS two independently relocated packed tile-pair initializers and 16 static rejections");
