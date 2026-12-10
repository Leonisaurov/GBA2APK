"use strict";
const A=require("node:assert/strict"), {local,upperBound}=require("./budget"), BASE=0x08000000;
function fixture(body,mask,queue) {
  const r=Buffer.alloc(2048), p=(body+0x103)&~3;
  const l=(i,reg,addr)=>0x4800|reg<<8|((addr-((body+2*i+4)&~3))>>>2);
  const n=body-12,w=body-2;
  const ws=[l(0,5,p),0x402a,0x40f2,0x0016,0x409e,0x25cc,l(6,4,p+4),
    0x951a,0x5963,0x199b,0x25d0,0x5965,0x42ab,0x9c1e,0xd822];
  r.writeUInt32LE(mask,p);r.writeUInt32LE(queue,p+4);
  r.writeUInt16LE(0x2301,n);r.writeUInt16LE(0xe003,n+2);r.writeUInt16LE(0x2302,w);
  ws.forEach((x,i)=>r.writeUInt16LE(x,body+i*2));
  return {r,p,n,w,ins:()=>local(r,{body:BASE+body,narrow:BASE+n,wide:BASE+w})};
}
for(const [b,m,q] of [[0x222,0xffff,0x02001000],[0x474,0x7ff,0x02033000]]) {
  const f=fixture(b,m,q),r=f.ins();
  A.equal(r.ok,true,JSON.stringify(r));
  A.equal(r.queue,q);A.equal(r.costMax,m*4);
  A.equal(upperBound(r.costMax,0x1000).maxAdd,r.costMax+0x1000);
  A.equal(upperBound(r.costMax,0xffffffff).ok,false);
  A.equal(upperBound(r.costMax,0xffffffff-r.costMax).ok,true);
}
function bad(mutate,why) {
  const f=fixture(0x244,0xffff,0x02001000);
  mutate(f);const r=f.ins();A.equal(r.ok,false);A.match(r.reason,why);
}
bad(f=>f.r.writeUInt16LE(0x231f,f.w),/wide width/);
bad(f=>f.r.writeUInt32LE(0x1ffff,f.p),/size mask/);
bad(f=>f.r.writeUInt16LE(0xe004,f.n+2),/narrow edge/);
bad(f=>f.r.writeUInt16LE(0xdc22,0x244+28),/unsigned HI/);
bad(f=>f.r.writeUInt16LE(0x1c00,0x244+26),/preserve comparison/);
console.log("PASS 2 relocated Thumb cost+guard slices, 5 shape negatives, uint32 overflow boundary");
