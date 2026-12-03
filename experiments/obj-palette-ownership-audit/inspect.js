"use strict";

const {translateThumb}=require("../../tools/arm");
const ROM=0x08000000, OBJ=0x05000200;
function inspect(rom, start) {
  try {
    const range=(a,n)=>Number.isInteger(a)&&a>=ROM+0xc0&&a+n<=ROM+rom.length;
    if(!range(start,18)||start%2)throw Error("setup bounds");
    const hw=a=>rom.readUInt16LE(a-ROM);
    let pc=start;
    const next=()=>{
      const at=pc,h=hw(pc);pc+=2;
      if(!translateThumb(h,at,hw(pc)))throw Error("translator refused");
      return [h,at];
    };
    const expect=(word,msg)=>{if(next()[0]!==word)throw Error(msg);};
    const lit=reg=>{
      const [h,at]=next();
      if((h&0xff00)!==(0x4800|reg<<8))throw Error("literal owner");
      const a=((at+4)&~3)+(h&255)*4;
      if(!range(a,4)||a<start+18)throw Error("pool overlaps code");
      return {a,v:rom.readUInt32LE(a-ROM)};
    };
    expect(0x0228,"unknown count setup (requires r5<<8)");
    const s=lit(1), d=lit(2), header=pc;
    if(d.v!==OBJ)throw Error("not exact OBJ palette");
    expect(0x880b,"load is not a halfword to r3");
    expect(0x8013,"store is not a halfword from r3");
    expect(0x1c92,"destination step mismatch");
    expect(0x1c89,"source step mismatch");
    expect(0x1e40,"countdown mismatch");
    const [b,at]=next();
    if((b&0xff00)!==0xd100||at+4+((b<<24)>>23)!==header)throw Error("backedge mismatch");
    const n=512, overlap=(a,aLen,b,bLen)=>a<b+bLen&&b<a+aLen;
    if(!range(s.v,n)||s.v%2||overlap(s.v,n,start,18)||
       [s.a,d.a].some(a=>overlap(s.v,n,a,4)))throw Error("source bounds or authority alias");
    for(let q=s.v;q<s.v+n;q+=2)if(hw(q)>0x7fff)throw Error("not strict RGB555");
    return {ok:true,start,header,backedge:at,exit:pc,source:s.v,
      destination:d.v,units:256,highBitClear:true,requiresLiveR5:1,
      scope:"loop shape only, no grant; predecessor closure and retire provenance required"};
  }catch(e){return {ok:false,reason:e.message};}
}
module.exports={inspect};
if(require.main===module){
  const r=inspect(require("node:fs").readFileSync(process.argv[2]),Number(process.argv[3]));
  console.log(JSON.stringify(r));if(!r.ok)process.exitCode=1;
}
