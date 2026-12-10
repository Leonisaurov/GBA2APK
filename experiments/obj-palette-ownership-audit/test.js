"use strict";
const A=require("node:assert/strict"), {inspect}=require("./inspect"), BASE=0x08000000;
function fixture(at,colors) {
  const r=Buffer.alloc(2048);
  const p=(at+0x43)&~3;
  const l=(reg,site,slot)=>0x4800|reg<<8|(slot-((site+4)&~3))/4;
  [0x0228,l(1,at+2,p),l(2,at+4,p+4),0x880b,0x8013,
    0x1c92,0x1c89,0x1e40,0xd1f9].forEach((h,i)=>r.writeUInt16LE(h,at+i*2));
  r.writeUInt32LE(BASE+colors,p);r.writeUInt32LE(0x05000200,p+4);
  for(let i=0;i<256;i++)r.writeUInt16LE((1777*i+83)&0x7fff,colors+i*2);
  return {r,p};
}
for(const [s,src] of [[0x13e,0x380],[0x2c0,0x4d8]]) {
  const q=inspect(fixture(s,src).r,BASE+s);
  A.equal(q.ok,true,JSON.stringify(q));A.equal(q.header,BASE+s+6);
  A.equal(q.source,BASE+src);A.equal(q.requiresLiveR5,1);
}
function bad(pat,mutate) {
  const f=fixture(0x13e,0x380);mutate(f);
  const q=inspect(f.r,BASE+0x13e);
  A.equal(q.ok,false);A.match(q.reason,pat);
}
bad(/halfword/,f=>f.r.writeUInt16LE(0x600b,0x13e+6));
bad(/halfword/,f=>f.r.writeUInt16LE(0x6013,0x13e+8));
bad(/count setup/,f=>f.r.writeUInt16LE(0x01e8,0x13e));
bad(/exact OBJ/,f=>f.r.writeUInt32LE(0x05000000,f.p+4));
bad(/backedge/,f=>f.r.writeUInt16LE(0xd1fa,0x13e+16));
bad(/alias/,f=>f.r.writeUInt32LE(BASE+f.p,f.p));
bad(/RGB555/,f=>f.r.writeUInt16LE(0x8000,0x380));
console.log("PASS 2 relocated Thumb OBJ palette loops, 7 negatives; no runtime authorization");
