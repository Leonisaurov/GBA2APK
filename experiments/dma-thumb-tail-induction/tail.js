"use strict";

const { translateThumb }=require("../../tools/arm");
const ROM=0x08000000, U32=0xffffffff, TAIL=196;

function inspect(rom,roots) {
  const code=new Set(), pool=new Set();
  try {
    let pc;
    function begin(addr) {
      if(!Number.isInteger(addr)||addr<ROM||addr%2) throw Error("invalid Thumb root");
      pc=addr;
    }
    function next() {
      const at=pc, off=at-ROM;
      if(code.has(at)) throw Error("colliding code slices");
      const h=rom.readUInt16LE(off);
      if(!translateThumb(h,at,off+4<=rom.length?rom.readUInt16LE(off+2):null))
        throw Error("decoder refused");
      pc+=2;code.add(at);return [h,at];
    }
    function exact(word,label) {
      if(next()[0]!==word)throw Error(label);
    }
    function lit(reg){
      const [h,at]=next();
      if((h&0xff00)!==(0x4800|reg<<8))throw Error("literal");
      const val=((at+4)&~3)+(h&255)*4;
      pool.add(val);pool.add(val+2);
      return rom.readUInt32LE(val-ROM);
    }
    begin(roots.init);
    for(const h of [0x2600,0x23a0,0xc248,0x3200,0x1e49,0xd1fb])
      exact(h,"startup zero and loop");
    exact(0x21c0,"startup record span");
    const queue=lit(2);
    if(queue%4||queue<0x02000000||queue+212>0x02040000)throw Error("queue");
    exact(0x5056,"startup head write");
    exact(0x032c,"startup limit computation");
    exact(0x21d0,"startup limit offset");
    exact(0x5054,"startup limit write");
    exact(0x6046,"startup side store shape");
    exact(0x32c0,"startup tail baseline offset");
    const initStore=pc;
    exact(0x6056,"startup tail write");
    // Prove base/offset of load and masked publish within one contiguous
    // candidate producer body, including preserving r4 and the SP spill.
    begin(roots.push);
    exact(0x23c4,"producer tail offset");
    exact(0x9316,"producer spill tail offset");
    if(lit(4)!==queue)throw Error("producer base");
    exact(0x58e3,"producer tail load");
    exact(0x250c,"record stride");
    exact(0x435d,"record index");
    const indexedStore=pc;
    for(const h of [0x5161,0x9b1a,0x58e1,0x1989,0x50e1,0x1961,0x7288,0x810a,
      0x9a1b,0x58a0,0x1c40,0x50a0,0x981f,0x6048])exact(h,"producer recorded writes");
    exact(0x9a16,"reloaded tail offset");
    exact(0x58a0,"tail reload");
    exact(0x1c40,"tail increment");
    exact(0x210f,"tail mask constant");
    exact(0x4001,"tail mask");
    const pushStore=pc;
    exact(0x50a1,"tail publish");
    begin(roots.reset);
    for(const h of [0x0001,0x20cc,0x2600,0x500e,0x20c4])exact(h,"reset zero and tail offset");
    const resetStore=pc;
    exact(0x500e,"reset tail write");
    if([...code].some(a=>pool.has(a)))throw Error("pool/code alias");
    return {ok:true,queue,tail:queue+TAIL,initStore,pushStore,resetStore,indexedStore,
      bound:[0,15],scope:"local writers only; conditional on closed entries and aliases"};
  }catch(e){return {ok:false,reason:e.message};}
}
function offsetAt(tail) {
  if(!Number.isInteger(tail)||tail<0||tail>U32)throw RangeError("uint32 tail");
  return Math.imul(tail,12)>>>0;
}
function nextTail(tail){offsetAt(tail);return (tail+1)&15;}
module.exports={inspect,offsetAt,nextTail};
if(require.main===module){
  const [path,i,p,r]=process.argv.slice(2);
  const out=inspect(require("node:fs").readFileSync(path),{init:Number(i),push:Number(p),reset:Number(r)});
  console.log(JSON.stringify(out)); if(!out.ok)process.exitCode=1;
}
