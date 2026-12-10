'use strict';
// Bounded diagnostic candidate, not a runtime grant nor a title-specific root.
const inspect=require('./retained-inspector');
const indexed=require('./retained-indexed-plan');
const ROM=0x08000000;
function references(rom,q){
 const half=pc=>{
  const o=pc-ROM;
  return Number.isInteger(o)&&o>=0xc0&&!(o&1)&&o+2<=rom.length ? rom.readUInt16LE(o):null;
 };
 const producer=q.writers[0], ownerBind=q.owners[0];
 const pub=half(producer.pc), owner=half(q.owner.pc), slot=half(q.slot.pc), use=half(q.pc);
 // Restrict priority to the exact current structured LDR/STR/BX subset.
 if([pub,owner,slot,use].some(x=>x===null)||
    (pub&0xf800)!==0x6000||(owner&0xf800)!==0x6800||(slot&0xf800)!==0x6800||
    (use&0xff87)!==0x4700||
    ((slot>>>3)&7)!==(owner&7)||((use>>>3)&15)!==(slot&7)||
    q.owner.canonical!==q.owner.base+4*((owner>>>6)&31)||
    q.slot.canonical!==q.slot.base+4*((slot>>>6)&31)||
    q.slot.base!==q.slot.canonical||
    !Number.isInteger(ownerBind.value)||
    q.writers[0].value!==q.target||q.resume===q.target)return null;
 return {publication:"word-store",ownerReference:"word-load",slotReference:"word-load",use:"thumb-bx"};
}
function inspectPlan(rom){
 if(!Buffer.isBuffer(rom)||rom.length>0x1000)return [];
 const r=inspect(rom);
 if(!r.eligible||r.evidence.length!==1)return indexed(rom);
 const q=r.evidence[0];
 if(!q.coherent||q.writers.length!==1||q.owners.length!==1||q.escapes.length||
    !Number.isInteger(q.target)||!(q.target&1)||q.writers[0].value!==q.target||
    q.writers[0].canonical!==q.slot.canonical||q.owners[0].canonical!==q.owner.canonical) return [];
 const off=(q.target&~1)-ROM;
 if(off<0xc0||off+2>rom.length)return [];
 const roles=references(rom,q);
 return roles?[{target:q.target,roles}]:[];
}
module.exports=rom=>inspectPlan(rom).map(x=>x.target);
module.exports.references=inspectPlan;
