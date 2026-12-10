"use strict";
const fs=require("node:fs"), BASE=0x08000000;
function fixture(OWN,SRC,seed){
  const H=OWN+8, DST=0x05000200;
  const color=i=>(seed+i*283)&0x7fff;
  const b=Buffer.alloc(2048),w=(a,v)=>b.writeUInt32LE(v>>>0,a), h=(a,v)=>b.writeUInt16LE(v,a);
  w(0,0xea00002e); b[0xb2]=0x96;
  [0xe3a00010,0xe129f000,0xe59fd004,0xe59f3004,0xe12fff13,0x03007f00,BASE+OWN-1]
    .forEach((x,i)=>w(0xc0+4*i,x));
  h(OWN-2,0x2501);
  const lit=(a,r,p)=>0x4800|r<<8|(p-((a+4)&~3))/4;
  const p=(OWN+0x53)&~3;
  [0x9503,0x0228,lit(OWN+4,1,p),lit(OWN+6,2,p+4),0x880b,0x8013,
    0x1c92,0x1c89,0x1e40,0xd1f9,0xe7fe].forEach((v,i)=>h(OWN+2*i,v));
  h((OWN+0x20),0x2501);h((OWN+0x22),0x0228);h((OWN+0x24),lit((OWN+0x24),1,p));h((OWN+0x26),lit((OWN+0x26),2,p+4));
  h((OWN+0x28),0xe000|(((H-(OWN+0x2c))>>1)&0x7ff));
  // Real IRQ handler: set r0=IF, acknowledge bit 0, BX LR.
  [0xe59f0008,0xe3a01001,0xe1c010b0,0xe12fff1e,0x04000202]
    .forEach((x,i)=>w((OWN+0x60)+4*i,x));
  w(p,BASE+SRC);w(p+4,DST);
  for(let i=0;i<256;i++)h(SRC+i*2,color(i));
  return b;
}
if(require.main===module)fs.writeFileSync(process.argv[2],fixture(...process.argv.slice(3).map(Number)));
module.exports={fixture};
