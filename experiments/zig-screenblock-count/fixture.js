"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const {admit,kernel,expected}=require("./size-count");
const B=0x08000000,p=0x162,pool=0x1b0,table=0x514,bias=2;
const r=Buffer.alloc(2048);
const h=(x,v)=>r.writeUInt16LE(v,x),w=(x,v)=>r.writeUInt32LE(v>>>0,x);
const lit=(site,reg)=>0x4800|reg<<8|(pool-((site+4)&~3))/4;
w(0,0xea00002e);r[0xb2]=0x96;
[0xe3a00010,0xe129f000,0xe59fd004,0xe59f3004,0xe12fff13,0x03007f00,(B+p-2)|1]
.forEach((v,i)=>w(0xc0+4*i,v));
h(p-2,0x2500+bias);
kernel.forEach((v,i)=>h(p+i*2,v??lit(p+i*2,2)));
[lit(p+22,2),0x2010,0x5810,0xe7fe].forEach((v,i)=>h(p+22+i*2,v));
w(pool,B+table);
for(let i=0;i<4;i++)w(table+4*i,expected(i^bias));
w(table+16,0x12345678);
assert.equal(admit(r,B+p).bias,2);
for(const mutate of [b=>b.writeUInt16LE(0x0f40,p+10),b=>b.writeUInt32LE(8,table+4),
 b=>b.writeUInt32LE(B+p,pool),b=>b.writeUInt16LE(0x1a52,p+18)]){
 const b=Buffer.from(r);mutate(b);assert.throws(()=>admit(b,B+p),/unproved/);
}
fs.writeFileSync(process.argv[2],r);
