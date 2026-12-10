"use strict";
const A=require("node:assert/strict"), {inspect,offsetAt,nextTail}=require("./tail"), BASE=0x08000000;
function fixture(start,queue) {
  const r=Buffer.alloc(2048), init=start, push=start+0x52, reset=start+0xb0, pool=(start+0x103)&~3;
  r.writeUInt32LE(queue,pool);
  const lit=(reg,at)=>0x4800|reg<<8|(pool-((at+4)&~3))/4;
  const put=(at,words)=>words.forEach((v,i)=>r.writeUInt16LE(v,at+i*2));
  put(init,[0x2600,0x23a0,0xc248,0x3200,0x1e49,0xd1fb,0x21c0,lit(2,init+14),0x5056,0x032c,0x21d0,0x5054,0x6046,0x32c0,0x6056]);
  put(push,[0x23c4,0x9316,lit(4,push+4),0x58e3,0x250c,0x435d,0x5161,0x9b1a,0x58e1,
    0x1989,0x50e1,0x1961,0x7288,0x810a,0x9a1b,0x58a0,0x1c40,0x50a0,0x981f,
    0x6048,0x9a16,0x58a0,0x1c40,0x210f,0x4001,0x50a1]);
  put(reset,[0x0001,0x20cc,0x2600,0x500e,0x20c4,0x500e]);
  return {r,init,push,reset,go:()=>inspect(r,{init:BASE+init,push:BASE+push,reset:BASE+reset})};
}
for(const [start,q] of [[0x1c0,0x02010000],[0x422,0x0202dd00]]){
  const f=fixture(start,q), result=f.go();
  A.equal(result.ok,true,JSON.stringify(result)); A.equal(result.tail,q+196);
}
for(let t=0;t<16;t++){
  A.ok(offsetAt(t)+11<192);
  A.ok(nextTail(t)>=0&&nextTail(t)<=15);
}
A.equal(nextTail(15),0);
// A writer outside the proof can set any tail after initialization;
// the mask on publication does not retroactively protect the prior store.
A.equal(offsetAt(17),204);
A.equal(nextTail(17),2);
function bad(edit,regex) {
  const f=fixture(0x1c0,0x02010000);edit(f);
  const x=f.go();A.equal(x.ok,false);A.match(x.reason,regex);
}
bad(f=>f.r.writeUInt16LE(0x211f,f.push+46),/mask constant/);
bad(f=>f.r.writeUInt16LE(0x46c0,f.push+48),/tail mask/);
bad(f=>f.r.writeUInt16LE(0x2601,f.reset+4),/reset zero/);
bad(f=>f.r.writeUInt16LE(0x6096,f.init+28),/startup tail write/);
console.log("PASS two matched Thumb writer shapes, 16-state induction, 4 negatives; unknown tail=17 aliases used before masking");
