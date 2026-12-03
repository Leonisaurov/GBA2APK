'use strict';
const other=require('../thumb-effect-ir/effects');
module.exports=function classify(op,pc,key){
  const imm=(op&0xf000)===0x8000;
  const sub=(op>>>9)&7;
  const exactReg=(op&0xf000)===0x5000 && [1,5,7].includes(sub);
  if(!imm&&!exactReg)return other(op,pc,key);
  const load=imm?!!(op&0x0800):sub!==1;
  const signed=!imm&&sub===7;
  const data=op&7,base=(op>>>3)&7;
  return {pc,isa:'Thumb',block:key,encodingBytes:2,word:op,kind:load?'load':'store',
    bytes:2,signed,base,data,writeback:false,baseResult:load&&data===base?'overwritten-by-load':'unchanged',
    accessByAddressParity:load?(signed?{even:'aligned-half-sign-extend',odd:'addressed-byte-sign-extend'}:
      {even:'aligned-half-zero-extend',odd:'aligned-half-rotate-right-8'}):
      {even:'aligned-half-write',odd:'aligned-half-write'},
    offset:imm?{kind:'immediate',bytes:((op>>>6)&31)*2}:{kind:'register',register:(op>>>6)&7}};
};
