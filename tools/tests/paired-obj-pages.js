"use strict";
const assert=require("node:assert/strict"),ROM=0x08000000,
    prep=require("../vram-tile-uploads").vramTileUploads,
    copy=require("../bounded-scalar-fields").armReferenceCopyBody(),
    half=[0xe2522002,0xa0d130b2,0xa0c030b2,0xcafffffb,0x012fff1e,0xe2922002,0x15d13000,0x15c03000,0xe12fff1e];
for(const id of [0,1]){
    const b=Buffer.alloc(0x3400),p=id?0x4d0:0x316,refs=(p+0x110)&~3,
        source=id?0x1400:0xf00,armSrc=id?0xa00:0x800,armDest=id?0x03001400:0x03000500,
        v=id?0xc40:0xb00,pv=v+12,shift=id?4:2,n=128<<shift,dst=id?0x06016000:0x06010400;
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),
        seq=(q,...v)=>v.forEach((n,i)=>h(q+2*i,n));
    const lit=(q,r,k,v)=>{h(q,0x4800|r<<8|((k-((q+4)&~3))>>>2));w(k,v);};
    const bl=(q,t)=>{const d=(t-q-4)>>1;seq(q,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    copy.forEach((op,i)=>w(armSrc+4*i,op));
    half.forEach((op,i)=>w(armSrc+0xe0+4*i,op));
    w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,armDest+56);
    w(pv,0xe7fd4778);w(pv+4,0xe51ff004);w(pv+8,armDest+0xe0);
    seq(p-12,0x2280,0x04d2,0x6813,0,0x400b,0x6013);
    lit(p-6,1,refs,0xfffff7ff);
    for(let i=0;i<2;i++){
        const q=p+12*i;
        h(q,0x2280);lit(q+2,1,refs+4+i*8,ROM+source+i*n);
        lit(q+4,0,refs+8+i*8,dst+i*n);h(q+6,0x0012|(shift<<6));bl(q+8,v);
    }
    h(p+24,0x2220);
    lit(p+26,1,refs+20,ROM+source+2*n);lit(p+28,0,refs+24,0x05000380);bl(p+30,pv);
    for(let k=0;k<2*n;k++)b[source+k]=((7*k)^(k>>>5)^((k>>>6)*11))&255;
    for(let k=0;k<16;k++)h(source+2*n+2*k,k*713);
    const ins=(off,count)=>Array.from({length:count},(_,j)=>({offset:off+4*j,width:4,thumb:false}));
    const bank={source:ROM+armSrc,dest:armDest,bytes:0x120,instructions:[...ins(0,copy.length),...ins(0xe0,half.length)]};
    const run=(x=b,bk=bank)=>prep(x,[bk]);
    const result=run();
    assert.deepEqual(result.plans.map(r=>r.copies),[[0,1].map(i=>({
        link:(ROM+p+12+12*i)|1,source:ROM+source+i*n,dst:dst+i*n,n
    }))]);
    assert.equal(result.dispatches[0].length,2);
    assert.equal(result.dispatches[0][1].bytes[14],b[source+n+14]);
    assert(result.sites.has(armDest+72));
    for(const edit of [
        x=>x.writeUInt32LE(ROM+source+n+4,refs+12), // ROM gap
        x=>x.writeUInt32LE(dst+n+32,refs+16), // VRAM gap
        x=>x.writeUInt32LE(0x06008000,refs+8), // not OBJ
        x=>x.writeUInt16LE(0x0052,p+18), // wrong paired length
        x=>x.writeUInt32LE(0xfffff3ff,refs), // two bits
        x=>x.writeUInt32LE(armDest+56,pv+8), // invalid palette veneer
        x=>x.writeUInt16LE(0x8000,source+2*n), // not BGR555
        x=>x.copy(x,source+n,source,source+n), // identical pages
        x=>x.fill(0,source,source+n), // no glyph diversity
    ]){
        const x=Buffer.from(b);edit(x);assert.equal(run(x).plans.length,0);
    }
    assert.equal(run(b,{...bank,instructions:bank.instructions.filter(x=>x.offset!==0xe8)}).plans.length,0);
    const smallA=0x2804,smallB=0x2904,smallDst=0x06008c80,lenA=id?32:96,lenB=id?96:64;
    for(const [q,from,to,len,r] of [[p+34,smallA,smallDst,lenA,refs+28],[p+44,smallB,smallDst+lenA,lenB,refs+36]]){
        h(q,0x2200|len);lit(q+2,1,r,ROM+from);lit(q+4,0,r+4,to);bl(q+6,v);
        for(let k=0;k<len;k++)b[from+k]=(k*7+from)&255;
    }
    h(p+54,0x2000);bl(p+56,p+0x90);bl(p+60,p+0xa0);
    const expanded=run();
    assert.deepEqual(expanded.plans[1].copies.map(x=>[x.source,x.dst,x.n]),[
        [ROM+smallA,smallDst,lenA],[ROM+smallB,smallDst+lenA,lenB]
    ]);
    for(const edit of [
        x=>x.writeUInt16LE(0x2200|lenA-1,p+34),
        x=>x.writeUInt32LE(0x05000320,refs+32),
        x=>x.writeUInt32LE(ROM+smallA+2,refs+28),
        x=>x.writeUInt32LE(smallDst+lenA+32,refs+40),
        x=>x.writeUInt16LE(0x2100,p+54)
    ]){
        const x=Buffer.from(b);edit(x);assert.equal(run(x).plans.length,1);
    }
}
console.log("PASS paired relocated OBJ/BG layouts and thirty corridor/resource negatives");
