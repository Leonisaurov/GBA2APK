"use strict";
const assert=require("node:assert/strict"),p=require("../arm-word-burst-copy-proof"),i=require("../arm-burst-interworking-proof"),B=0x08000000;
function make(b,d,r,t,sv,x){
 const a=0xc0+d,l=0x100+d,s=0x300+d,w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
 const lit=(p,t,q,v)=>{w(p,0xe59f0000|(t<<12)|(q-p-8));w(q,v);};
 const branch=(p,q,c=14)=>w(p,(c<<28)|0x0a000000|(((q-p-8)>>2)&0xffffff));
 lit(a,0,0x140+d,B+s);lit(a+4,1,0x144+d,r);w(a+8,0xe3a02004);
 w(a+12,0xe8b00030);w(a+16,0xe8a10030);w(a+20,0xe2522001);branch(a+24,a+12,1);branch(a+28,l);
 lit(l,3,0x14c+d,r);w(l+4,0xe1a0e00f);w(l+8,0xe12fff13);
 w(s,0xe1a0000e|(sv<<12));w(s+4,0xe3a00009|(x<<12));w(s+8,0xe28f0009|(t<<12));
 w(s+12,0xe28fe000);w(s+16,0xe12fff10|t);w(s+20,0xe12fff10|sv);
 h(s+24,0x3007|(x<<8));h(s+26,0x4770);w(s+28,0x89abcdef);
 return {a,l,s};
}
let n=0;
for(const [d,r,t,sv,x] of [[0,0x03003000,3,6,0],[0x400,0x02001000,4,12,2]]){
 const b=Buffer.alloc(0x1000),{a,l,s}=make(b,d,r,t,sv,x),armStarts=[B+a],receipt=p.discover(b,{armStarts})[0],args={armStarts,receipt};
 const q=i.inspect(b,args);
 assert(q);assert.equal(q.producer,receipt);assert.equal(q.requiresLiveInstall,true);
 assert.deepEqual(q.spans,[0,28]);assert.deepEqual(q.clobbers,[sv,x,t,14]);
 assert.deepEqual(q.steps.map(e=>[e.at,e.destination,e.mode]),[[r+16,r+25,"Thumb"],[r+26,r+20,"ARM"],[r+20,B+l+12,"ARM"]]);
 const w=o=>b.readUInt32LE(o), edit=(o,v)=>{const c=Buffer.from(b);c.writeUInt32LE(v>>>0,o);return c;};
 for(const [o,v] of [[s,w(s)^1],[s,0xe1a0000e|(t<<12)],[s,0xe1a0000e|(x<<12)],
  [s+4,w(s+4)^0x10000000],[s+8,w(s+8)^1],[s+8,w(s+8)+2],[s+8,w(s+8)^0x10000000],
  [s+12,w(s+12)+1],[s+12,w(s+12)+4],[s+12,w(s+12)^0x1000],[s+16,w(s+16)^1],[s+20,w(s+20)^1],
  [s+24,w(s+24)^0x100],[s+24,w(s+24)^0x00080000],[0x140+d,B+s+4],
  [0x144+d,r+4],[0x14c+d,r+4],[a+8,0xe3a02002]]){
   assert.equal(i.inspect(edit(o,v),args),null,"mutation "+o.toString(16));n++;
 }
 assert.deepEqual(i.inspect(edit(s+28,0xe12fff1e),args),q); // opaque is not decoded
 for(const wrong of [{armStarts:[],receipt},{armStarts,receipt:{...receipt}},{armStarts,receipt:Object.freeze({...receipt,bytes:24})}]){
   assert.equal(i.inspect(b,wrong),null);n++;
 }
 assert.equal(i.inspect(b,args,(p,len)=>p<=B+s&&B+s<p+len),null);n++;
}
const b=Buffer.alloc(0x2000),f=make(b,0,0x03003000,3,6,0),g=make(b,0x800,0x03003010,3,6,0),receipt=p.discover(b,{armStarts:[B+f.a]})[0];
assert(receipt);assert.equal(i.inspect(b,{receipt,armStarts:[B+f.a,B+g.a]}),null);n++;
console.log("PASS 2 relocations, "+n+" denied controls; immutable/opaque donor distinction");
