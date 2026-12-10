"use strict";

const { translateThumb } = require("../../tools/arm");
const ROM=0x08000000, MAX=0xffffffff;
function local(rom, options) {
  const { body, narrow, wide }=options;
  try {
    const words=new Set(), pool=new Set();
    let pc=0;
    function begin(addr) {
      if(!Number.isInteger(addr)||addr<ROM||addr%2) throw Error("bad code root");
      pc=addr;
    }
    function take() {
      const at=pc, off=at-ROM;
      if(words.has(at)) throw Error("overlapping slices");
      const h=rom.readUInt16LE(off);
      if(!translateThumb(h,at,off+4<=rom.length?rom.readUInt16LE(off+2):null))
        throw Error("decoder refused");
      words.add(at);pc+=2;return [h,at];
    }
    function expect(h,msg) {if(take()[0]!==h) throw Error(msg);}
    function literal(reg) {
      const [h,at]=take();
      if((h&0xff00)!==(0x4800|(reg<<8))) throw Error("literal");
      const a=((at+4)&~3)+(h&255)*4;
      pool.add(a);pool.add(a+2);
      return rom.readUInt32LE(a-ROM);
    }
    begin(narrow);expect(0x2301,"narrow width"); // MOV r3,#1
    const [br,at]=take();
    if((br&0xf800)!==0xe000||at+4+((br<<21)>>20)!==body)throw Error("narrow edge");
    begin(wide);expect(0x2302,"wide width"); // MOV r3,#2
    if(pc!==body)throw Error("wide edge");
    begin(body);
    const mask=literal(5);
    if(mask===0||mask>0xffff)throw Error("size mask");
    expect(0x402a,"mask size"); // ANDS r2,r5
    expect(0x40f2,"divide into units"); // LSRS r2,r6: every shift maps [0,mask] to subset.
    expect(0x0016,"copy units");
    expect(0x409e,"scale cost"); // LSLS r6,r3; max 2 is proved only on examined edges.
    expect(0x25cc,"used offset");
    const queue=literal(4);
    if(queue%4||queue<0x02000000||queue+212>0x02040000)throw Error("queue bounds");
    expect(0x951a,"spill used offset");
    expect(0x5963,"used load");
    expect(0x199b,"used plus cost");
    expect(0x25d0,"limit offset");
    expect(0x5965,"limit load");
    expect(0x42ab,"unsigned compare operands");
    expect(0x9c1e,"preserve comparison flags");
    const [b,bpc]=take(), fail=bpc+4+((b<<24)>>23);
    if((b&0xff00)!==0xd800||fail<=pc||fail+2>ROM+rom.length)throw Error("unsigned HI reject");
    if([...words].some(a=>pool.has(a))||pool.has(fail))throw Error("code/pool alias");
    return {ok:true,costMax:mask*4,queue,failedTarget:fail,passesAt:pc,
      scope:"two analyzed inbound edges, no closed-world or publish authority"};
  } catch(e) { return {ok:false,reason:e.message}; }
}
// Arithmetic lemma only: publication needs global exclusivity and the same used/limit
// values as the compare. Caller-provided budget is never evidence of those facts.
function upperBound(costMax, candidateBudget) {
  if(!Number.isInteger(costMax)||costMax<0||costMax>MAX||
     !Number.isInteger(candidateBudget)||candidateBudget<0||candidateBudget>MAX)
    return {ok:false};
  const maxAdd=candidateBudget+costMax;
  return maxAdd>MAX?{ok:false}:{ok:true,maxAdd,scope:"conditional invariant only"};
}
module.exports={local,upperBound};
if(require.main===module){
  const [, , file, b,n,w]=process.argv;
  const r=local(require("node:fs").readFileSync(file),{body:Number(b),narrow:Number(n),wide:Number(w)});
  console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;
}
