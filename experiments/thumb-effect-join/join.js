'use strict';
const sign=(n,b)=>(n<<(32-b))>>(32-b);
// Bounded incoming reaching definitions, no type/ownership/predicate proof.
module.exports=function join(rows,root,query){
  const at=new Map(),candidates=[],reasons=new Set();
  for(const r of rows){
    const old=at.get(r.pc);
    if(old && (old.word!==r.word || old.kind!==r.kind || old.reason!==r.reason)) at.set(r.pc,null);
    else if(!at.has(r.pc)) at.set(r.pc,r);
  }
  const q=at.get(query);
  if(!q||!['load','store'].includes(q.kind))return {status:'unknown',reasons:['query-not-captured']};
  const work=[{pc:root,def:null,path:[]}];
  let count=0;
  while(work.length){
    const {pc,def,path}=work.pop();
    if(++count>64){reasons.add('budget');break;}
    const r=at.get(pc);
    if(!r){reasons.add('unaccepted-or-ambiguous-site');continue;}
    if(pc===query){
      if(def)candidates.push(def);else reasons.add('missing-base-definition');
      continue;
    }
    if(path.includes(pc)){reasons.add('cycle');continue;}
    if(r.reason==='not-confirmed-by-ordinary-lowering'||r.reason==='changed-lowering'){
      reasons.add('unconfirmed-lowering');continue;
    }
    const w=r.word, push=(p,d=def)=>work.push({pc:p,def:d,path:[...path,pc]});
    if((w&0xf800)===0x2000){ // MOVS low rd,#imm
      push(pc+2,((w>>>8)&7)===q.base?{producer:pc,register:q.base,value:w&255}:def);
    }else if((w&0xf800)===0x2800){ // CMP low rn,#imm writes flags only
      push(pc+2);
    }else if((w&0xf000)===0xd000&&((w>>>8)&15)<14){
      push(pc+2);push(pc+4+2*sign(w&255,8));
    }else if((w&0xf800)===0xe000){
      push(pc+4+2*sign(w&2047,11));
    }else if((w&0xff87)===0x4700){
      reasons.add('dynamic-incoming-not-closed');
    }else reasons.add('unmodeled-instruction');
  }
  if(!candidates.length)reasons.add('no-incoming-base');
  const unique=[...new Map(candidates.map(c=>[c.producer,c])).values()].sort((a,b)=>a.producer-b.producer);
  return {status:reasons.size?'unknown':'candidate-set',base:q.base,offset:q.offset,candidates:unique,reasons:[...reasons]};
};
