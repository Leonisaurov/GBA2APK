'use strict';
const sx=(v,b)=>(v<<(32-b))>>(32-b);
const canonical=a=>a>>>24===2?0x02000000+(a&0x3ffff):a>>>24===3?0x03000000+(a&0x7fff):null;
module.exports=function inspect({rows,start,query,slot}){
  const at=new Map();
  for(const r of rows) if(at.has(r.pc))at.set(r.pc,null);else at.set(r.pc,r);
  const q=[{pc:start,regs:{}}],results=[];
  for(let budget=0;q.length&&budget<32;budget++){
    const {pc,regs}=q.pop(),r=at.get(pc);
    if(!r||['not-confirmed-by-ordinary-lowering','changed-lowering'].includes(r.reason)){
      results.push({reason:'unknown-site'});continue;
    }
    const w=r.word,go=(p,rs=regs)=>q.push({pc:p,regs:rs});
    if(pc===query){
      if(r.kind!=='store'||r.bytes!==1||r.offset.kind!=='immediate'){
        results.push({reason:'unknown-store'});continue;
      }
      const b=regs[r.base], a=Number.isInteger(b)?canonical((b+r.offset.bytes)>>>0):null;
      results.push(a===null?{reason:'unknown-base'}:{lane:a,reason:a>=slot&&a<slot+4?'physical-overlap':'disjoint'});
    }else if((w&0xf800)===0x2800)go(pc+2);
    else if((w&0xf000)===0xd000&&((w>>>8)&15)<14){go(pc+2);go(pc+4+sx(w&255,8)*2);}
    else if((w&0xf800)===0xe000)go(pc+4+sx(w&0x7ff,11)*2);
    else if((w&0xf800)===0x2000)go(pc+2,{...regs,[(w>>>8)&7]:w&255});
    else if((w&0xf800)===0x3000){
      const d=(w>>>8)&7;
      go(pc+2,{...regs,[d]:Number.isInteger(regs[d])?(regs[d]+(w&255))>>>0:null});
    }else if((w&0xf800)===0x0000){
      const src=regs[(w>>>3)&7];
      go(pc+2,{...regs,[w&7]:Number.isInteger(src)?(src<<((w>>>6)&31))>>>0:null});
    }else if(r.kind==='load')go(pc+2,{...regs,[r.data]:null});
    else results.push({reason:'unmodeled-site'});
  }
  if(q.length)results.push({reason:'budget'});
  // Even all-disjoint would only remove this one diagnostic barrier.
  return {barrier:results.length===0||results.some(r=>r.reason!=='disjoint'),results};
};
