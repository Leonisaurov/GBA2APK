'use strict';
// Recognize a limited complete original producer and indexed reader in the
// disposable preview: no symbols, profiles, title ID or title key.
const ROM=0x08000000;
const sign=(x,n)=>(x<<(32-n))>>(32-n);
const cb=a=>(a>>>24)===2?0x02000000+(a&0x3ffff):(a>>>24)===3?0x03000000+(a&0x7fff):null;
const fit=(rom,a,n)=>Number.isInteger(a)&&a>=ROM&&a+n<=ROM+rom.length&&(!(a&(n-1)));
const ok=(x)=>{if(!x)throw Error('unproved indexed corridor');};
module.exports=function indexed(rom){
 try{
  const h=a=>{ok(fit(rom,a,2));return rom.readUInt16LE(a-ROM);};
  const w=a=>{ok(fit(rom,a,4));return rom.readUInt32LE(a-ROM);};
  const alit=(a,r)=>{
   const op=w(a);
   ok(((op&0xff7ff000)>>>0)===((0xe51f0000|(r<<12))>>>0));
   const p=a+8+(op&0x800000?1:-1)*(op&0xfff);ok(p>a);return w(p);
  };
  const tlit=(a,r)=>{
   const op=h(a);ok((op&0xff00)===(0x4800|(r<<8)));
   const p=((a+4)&~3)+4*(op&255);ok(p>a);return w(p);
  };
  const tb=a=>{const op=h(a);ok((op&0xf800)===0xe000);return a+4+2*sign(op&0x7ff,11);};
  const tc=(a,tag)=>{const op=h(a);ok((op&0xff00)===tag);return a+4+2*sign(op&255,8);};
  const inRam=(a,n)=>{
   const physical=cb(a);
   ok(Number.isInteger(a)&&a>=0&&a<=0xffffffff&&physical!==null&&n>=1&&n<=512&&a+n-1<=0xffffffff);
   ok(cb(a+n-1)===physical+n-1);return physical;
  };
  const a=w(ROM);ok(a>>>24===0xea);
  const start=ROM+8+4*sign(a&0xffffff,24);
  ok(start>=ROM+0xc0&&w(start)===0xe321f0df);
  const parent=alit(start+4,4),row=alit(start+8,0);
  ok(!(parent&3)&&!(row&3)&&w(start+12)===0xe5840004&&w(start+16)===0xe3a03001);
  const b=w(start+20);ok(b>>>12===0xe5c03);const active=b&0xfff;
  const entry=alit(start+24,3);ok((entry&1)&&w(start+28)===0xe12fff13);
  const p=entry-1, target=tlit(p,1), store=h(p+2), s=tb(p+4);
  ok(p>=start+32&&s>p+4&&(store&0xf83f)===0x6001);
  const f=((store>>>6)&31)*4;
  const idx=tlit(s,2), cmp=h(s+2);ok((cmp&0xff00)===0x2a00);
  const count=cmp&255, bad=tc(s+4,0xd200),stride=tlit(s+6,3),arena=tlit(s+10,0);
  ok(h(s+8)===0x435a&&h(s+12)===0x1880); // MULS r2,r3 then ADD r0,r0,r2
  ok(Number.isInteger(idx)&&idx<count&&count>0&&!(arena&3)&&stride>=8&&stride<=64&&!(stride&3));
  const lo=inRam(arena,count*stride),ownerField=inRam(parent+4,4);
  ok(ownerField+4<=lo||ownerField>=lo+count*stride);
  ok(row===arena+idx*stride&&inRam(row,stride)===lo+idx*stride);
  const activeOp=h(s+14);ok((activeOp&0xf83f)===0x7803&&((activeOp>>>6)&31)===active&&active<stride);
  ok(h(s+16)===0x2b01&&tc(s+18,0xd100)===bad&&bad>s+26&&tb(bad)===bad);
  const ld=h(s+20);ok((ld&0xf83f)===0x6801);
  const offset=((ld>>>6)&31)*4;
  ok(offset>0&&offset===f&&offset+4<=stride&&(active<offset||active>=offset+4));
  const resume=tlit(s+22,3);
  ok(h(s+24)===0x469e&&h(s+26)===0x4708&&(resume&1)&&(target&1));
  ok((resume&~1)>bad&&(target&~1)>(resume&~1)&&tb(resume-1)===resume-1&&h(target-1)===0x4770);
  return [{target,roles:{publication:"word-store",ownerReference:"exact-row-binding",
    slotReference:"indexed-word-load",use:"thumb-bx",index:idx,stride,fieldOffset:offset}}];
 }catch{return [];}
};
