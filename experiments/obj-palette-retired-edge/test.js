"use strict";
const A=require("node:assert/strict"), {makeGrant}=require("./grant");
const colors=Array.from({length:256},(_,i)=>(a=>a&0x7fff)(73+i*283));
for(const [start,source] of [[0x08000344,0x08000800],[0x08012b02,0x08021192]]) {
  const destination=0x05000200,h=start+6,ownerFrom=start-2;
  function world() {
    const {driver,read}=makeGrant({ownerFrom,start,source,destination},colors);
    const r=new Int32Array(16); let writes=0;
    const out=new Uint16Array(258).fill(0xffff);
    const e=(pc,next,taken=false)=>driver.retire({pc,next,thumb:true,taken,r});
    const pull=(extra={})=>read({pc:h,address:r[1],width:2,thumb:true,r,...extra});
    function owner() {
      r[5]=1;e(ownerFrom,start);r[0]=256;e(start,start+2);
      r[1]=source;e(start+2,start+4);
      r[2]=destination;e(start+4,h);
    }
    function consume() {
      const color=pull();e(h,h+2);
      out[1+(r[2]-destination)/2]=color; writes++; e(h+2,h+4);
      r[2]+=2;e(h+4,h+6);
      r[1]+=2;e(h+6,h+8);
      r[0]--;e(h+8,h+10);
      const taken=r[0]!==0;e(h+10,taken?h:h+12,taken);
    }
    return {r,driver,out,e,pull,owner,consume,writes:()=>writes};
  }
  const good=world();good.owner();for(let i=0;i<256;i++)good.consume();
  A.deepEqual([...good.out],[0xffff,...colors,0xffff]);A.equal(good.writes(),256);
  A.throws(good.pull,/unproved/);
  // Direct alien branch deliberately presents the genuine setup's exact tuple.
  const inject=world();inject.r.set([256,source,destination]);inject.e(start-2,h,true);
  A.throws(inject.pull,/unproved/);A.equal(inject.writes(),0);
  const jump=world();jump.owner();jump.consume();
  jump.e(start-2,h,true); // genuine next tuple, not genuine BNE retirement
  A.throws(jump.pull,/unproved/);A.equal(jump.writes(),1);
  const irq=world();irq.owner();irq.consume();irq.driver.irq();
  A.throws(irq.pull,/unproved/);A.equal(irq.writes(),1);
  const skipOwner=world();skipOwner.r[5]=1;skipOwner.r.set([256,source,destination]);
  skipOwner.e(start-4,start,true);skipOwner.e(start,start+2);
  skipOwner.e(start+2,start+4);skipOwner.e(start+4,h);
  A.throws(skipOwner.pull,/unproved/);
  const reset=world();reset.owner();reset.driver.reset();
  A.throws(reset.pull,/unproved/);
  const repeated=world();repeated.owner();A.equal(repeated.pull(),colors[0]);
  A.throws(repeated.pull,/unproved/);
  const wrong=world();wrong.owner();A.throws(()=>wrong.pull({width:4}),/unproved/);
  const forgedRenew=world();forgedRenew.owner();
  forgedRenew.r.set([255,source+2,destination+2]);forgedRenew.e(h+10,h,true);
  A.throws(forgedRenew.pull,/unproved/);A.equal(forgedRenew.writes(),0);
}
console.log("PASS two relocated 256-color copies + canaries; foreign exact-tuple edge, repeated read, missing real loop, width, IRQ/reset denied");
