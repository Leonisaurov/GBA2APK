"use strict";
const assert=require("node:assert/strict"),{vramTileUploads}=require("../vram-tile-uploads");
const COPY=require("../bounded-scalar-fields").armReferenceCopyBody();
const FILL=[0xe1a02c02,0xe1822422,0xe1822822,0xe1a03002,0xe3510040,0xba00000c,0xe92d03f0,0xe1a04002,
    0xe1a05003,0xe1a06002,0xe1a07003,0xe1a08002,0xe1a09003,0xe2511020,0xa8a003fc,0xcafffffc,
    0xe8bd03f0,0x012fff1e,0xe2811020,0xe2511008,0xa8a0000c,0xcafffffc,0x012fff1e,0xe2911004,
    0xa4802004,0x012fff1e,0xe1b01f81,0x20c020b2,0x44c02001,0xe12fff1e];
const ROM=0x08000000,p=0x460,v=0x700,f=0x740,copy=0xa00,fill=0xb00,data=0x1600,refs=p+0x90;
const arm=0x03000400,fillArm=0x03004000,gameReg=0x03002000,dst=0x06000140;
const b=Buffer.alloc(0x2200),h=(q,x)=>b.writeUInt16LE(x,q),w=(q,x)=>b.writeUInt32LE(x>>>0,q);
const seq=(q,x)=>x.forEach((n,i)=>h(q+2*i,n));
const lit=(q,r,n,x)=>{const a=refs+4*n;h(q,0x4800|r<<8|((a-((q+4)&~3))/4));w(a,x);};
const call=(q,t)=>{const d=(t-q-4)>>1;seq(q,[0xf000|((d>>11)&2047),0xf800|(d&2047)]);};
COPY.forEach((x,i)=>w(copy+4*i,x));FILL.forEach((x,i)=>w(fill+4*i,x));
seq(p+2,[0x681a,0x23d4,0x58d3,0xb510,0x2b01,0xd017,0x2b03,0xd00f,0x2b00,0xd007]);
lit(p,3,0,gameReg);
seq(p+32,[0xbc10,0xbc01,0x4700]);
for(const [i,at] of [22,38,62].entries()){
    h(p+at,0x2220);lit(p+at+2,1,i+1,ROM+data+i*32);lit(p+at+4,0,4,dst);call(p+at+6,v);
    for(let j=0;j<32;j++)b[data+i*32+j]=i?((j*3+i)&255):0x11;
}
seq(p+48,[0xe7f6,0x2200,0x2120]);
lit(p+54,0,4,dst);call(p+56,f);h(p+60,0xe7f0);h(p+72,0xe7ea);
for(const [a,target] of [[v,arm+56],[f,fillArm]]){w(a,0xe7fd4778);w(a+4,0xe51ff004);w(a+8,target);}
const banks=[{source:ROM+copy,dest:arm,bytes:4*COPY.length,instructions:COPY.map((_,i)=>({offset:4*i,thumb:false,width:4}))},
    {source:ROM+fill,dest:fillArm,bytes:4*FILL.length,instructions:FILL.map((_,i)=>({offset:4*i,thumb:false,width:4}))}];
const good=vramTileUploads(b,banks);assert.equal(good.plans[0]?.copies.length,3);
assert.deepEqual(good.dispatches[0][0].bytes,Array(32).fill(0x11));
for(const mutate of [x=>x.writeUInt16LE(0xe7eb,p+72),x=>x.writeUInt32LE(fillArm+4,f+8),x=>x.writeUInt32LE(dst+1,refs+16)]){
    const x=Buffer.from(b);mutate(x);assert.equal(vramTileUploads(x,banks).plans.length,0);
}
console.log("PASS all three paired code/data settings tile branches, solid tile, and proven zero-fill arm");
