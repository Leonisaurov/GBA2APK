"use strict";
const assert=require("node:assert/strict");
const {vramTileUploads}=require("../vram-tile-uploads"),COPY=require("../bounded-scalar-fields").armReferenceCopyBody();
const ROM=0x08000000;
for(let n=0;n<2;n++){
    const b=Buffer.alloc(0x2400),p=0x400+0x40*n,d=0x800+0x180*n,q=0x700,
        table=0x1200+0x80*n,bankDest=0x03000600+n*0x300,bankSource=0x1400+0x100*n,
        slot=0x03003100+n*0x80,dst=0x06010e00+n*0x80;
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,...ops)=>ops.forEach((op,i)=>h(p+2*i,op));
    const lit=(p,r,pool,v)=>{h(p,0x4800|(r<<8)|((pool-((p+4)&~3))/4));w(pool,v);};
    const bl=(p,t)=>{const delta=(t-p-4)>>1;seq(p,0xf000|((delta>>11)&2047),0xf800|(delta&2047));};
    const br=(p,t)=>h(p,0xe000|(((t-p-4)>>1)&2047));
    COPY.forEach((op,i)=>w(bankSource+4*i,op));
    const banks=[{source:ROM+bankSource,dest:bankDest,bytes:COPY.length*4,
        instructions:COPY.map((x,i)=>({offset:i*4,width:4,thumb:false}))}];
    seq(p-24,0x22d0,0x4699,0x50e7);
    lit(p-18,3,p+0x80,0xffffe001);seq(p-16,0x83b3,0x84b3);
    lit(p-12,3,p+0x84,0x20004200);h(p-10,0x6233);
    lit(p-8,3,p+0x88,slot);seq(p-6,0x3108,0x50a1);lit(p-2,0,p+0x8c,dst);
    seq(p,0x6819,0x3ab0);bl(p+4,q);
    w(q,0xe7fd4778);w(q+4,0xe51ff004);w(q+8,bankDest+56);
    const arms=[d+0x10,d+0x28,d+0x3a,d+0x50],last=arms[3];
    seq(d-8,0x2b03,0xd800|((last-d+2)>>1));lit(d-4,2,d+0x80,ROM+table);
    seq(d-2,0x009b,0x58d3,0x469f);
    arms.forEach((x,i)=>w(table+4*i,ROM+x));
    const assets=[0x1800,0x1900,0x1a00,0x1b00].map(x=>x+n*0x40);
    for(const [i,a] of arms.entries()){
        const pool=d+0xa0+8*i;lit(a,3,pool,slot);
        if(i===0){
            h(a+2,0x469a);lit(a+4,1,pool+4,ROM+assets[i]);seq(a+6,0x22c0,0x6019);
        }else if(i===1){
            lit(a+2,1,pool+4,ROM+assets[i]);h(a+4,0x469a);br(a+6,arms[0]+6);
        }else{
            seq(a+2,0x469a,0x4652);lit(a+6,3,pool+4,ROM+assets[i]);h(a+8,0x6013);
        }
        b.fill(i*0x11,assets[i],assets[i]+32); // uniform is structurally valid
    }
    const prep=rom=>vramTileUploads(rom,banks),out=prep(b),plan=out.plans[0];
    assert.equal(plan.copies.length,4);assert.equal(out.dispatches[0].length,4);
    assert.deepEqual(plan.copies.map(x=>x.source),assets.map(x=>ROM+x));
    assert.ok(out.dispatches[0].every(x=>x.live.slot===slot&&x.live.carrier===3&&x.dst===dst&&x.n===32));
    for(const [at,value,width] of [[d-8,0x2b04,2],[arms[0]+8,0x6059,2],[p+2,0x3ab4,2],
        [d+0xac,0x040000d4,4],[d+0xbc,ROM+bankSource,4],[table+4,ROM+arms[0]+2,4]]){
        const m=Buffer.from(b);m["writeUInt"+(width*8)+"LE"](value,at);
        assert.equal(prep(m).plans.length,0);
    }
    const neighbor=Buffer.from(b);neighbor[assets[3]+32]^=0xa;
    assert.deepEqual(prep(neighbor).dispatches,out.dispatches);
}
console.log("PASS relocated closed skin tile publishers, owner, missing case, and neighbor guards");
