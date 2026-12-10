'use strict';
module.exports=function classify(op,pc,key){
  const row={pc,isa:'Thumb',block:key,encodingBytes:2,word:op};
  if((op&0xfc00)===0x4400)
    return {...row,kind:'unknown',reason:'high-register-or-control'};
  if((op&0xf800)===0x4800)
    return {...row,kind:'unknown',reason:'pc-relative'};
  if((op&0xf000)===0x9000)
    return {...row,kind:'unknown',reason:'sp-relative'};
  if((op&0xf000)===0xc000 || (op&0xf600)===0xb400)
    return {...row,kind:'unknown',reason:'multi-register-writeback'};
  const imm=(op&0xe000)===0x6000;
  const reg=(op&0xf200)===0x5000;
  if(!imm&&!reg)return {...row,kind:'unknown',reason:'outside-word-byte-subset'};
  const bytes=(op & (imm?0x1000:0x0400))?1:4;
  const load=!!(op&0x0800);
  const data=op&7,base=(op>>>3)&7;
  return {...row,kind:load?'load':'store',bytes,data,base,writeback:false,
    baseResult:load&&data===base?'overwritten-by-load':'unchanged',
    offset:imm?{kind:'immediate',bytes:((op>>>6)&31)*bytes}:{kind:'register',register:(op>>>6)&7}};
};
