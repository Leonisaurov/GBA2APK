'use strict';
// Symbolic, diagnostic subset for a straight-line Thumb leaf. No ABI assumption.
const ROM=0x08000000, u32=a=>Number.isInteger(a)&&a>=0&&a<=0xffffffff;
function canonical(a) {
  if(!u32(a)||(a&3))return null;
  if(a>>>24===2)return 0x02000000+(a&0x3ffff);
  if(a>>>24===3)return 0x03000000+(a&0x7fff);
  return null;
}
function summarize(rom,entry,sp,requested=[4,5,6,7,8,9,10,11]) {
  const unknown=reason=>({status:'unknown',reason});
  const checked=[...new Set(requested)];
  if(!u32(entry)||(entry&1)!==1||canonical(sp)===null||!checked.length||
     !checked.every(i=>Number.isInteger(i)&&i>=4&&i<=11)) return unknown('invalid-input');
  const offset=(a,n)=>{if(!u32(a)||a% n||a<ROM||a-ROM+n>rom.length)throw Error('out-of-range');return a-ROM;};
  const regs=Array.from({length:16},(_,i)=>Symbol('incoming R'+i));
  const before=regs.slice(), stack=new Map();
  regs[13]=sp;
  const absoluteStack=off=>{
    const a=sp+off, v=canonical(a);
    // The simulated frame itself must be physically continuous and small.
    if(off>0||off< -128||v!==canonical(sp)+off)throw Error('stack-range-or-alias');
    return v;
  };
  const bits=(op,lr)=>Array.from({length:8},(_,i)=>i).filter(i=>op&(1<<i)).concat(lr?[14]:[]);
  let pc=entry-1, cursor=0;
  for(let n=0;n<48;n++,pc+=2){
    try {
      const op=rom.readUInt16LE(offset(pc,2));
      if (op===0x4770){
        if(cursor!==0||stack.size||regs[14]!==before[14]) return unknown('unpaired-return-or-stack');
        if(!checked.every(r=>regs[r]===before[r])) return unknown('requested-register-not-preserved');
        return {status:'validated',registers:checked,returnSite:pc};
      }
      if((op&0xfe00)===0xb400){
        const rs=bits(op,op&0x100);
        if(!rs.length)return unknown('empty-push');
        cursor-=4*rs.length;
        for(const [i,r] of rs.entries()) stack.set(absoluteStack(cursor+4*i),regs[r]);
        regs[13]=sp+cursor;
      }else if((op&0xff00)===0xbc00){
        const rs=bits(op,false);
        if(!rs.length)return unknown('empty-pop');
        for(const r of rs){
          const slot=absoluteStack(cursor);
          if(!stack.has(slot))return unknown('unknown-pop-value');
          regs[r]=stack.get(slot);stack.delete(slot);cursor+=4;
        }
        regs[13]=sp+cursor;
      }else if((op&0xff00)===0x4600){
        const d=(op&7)|((op>>>4)&8),r=(op>>>3)&15;
        if(d===13||d===15||r===15)return unknown('unsupported-high-mov');
        regs[d]=regs[r];
      }else if((op&0xf800)===0x2000){
        regs[(op>>>8)&7]=op&255;
      }else if((op&0xf800)===0x4800){
        const a=((pc+4)&~3)+4*(op&255);
        regs[(op>>>8)&7]=rom.readUInt32LE(offset(a,4));
      }else if((op&0xf800)===0x6000){
        const a=regs[(op>>>3)&7];
        if(!u32(a))return unknown('unproved-store-base');
        const dest=canonical(a+4*((op>>>6)&31));
        if(dest===null)return unknown('unproved-store-address');
        if(stack.has(dest))return unknown('store-overlaps-live-stack-lane');
      }else return unknown('unsupported-instruction');
    }catch(e){return unknown(e.message);}
  }
  return unknown('step-bound');
}
module.exports=summarize;
