'use strict';
const r=require('../thumb-indexed-scheduler-ir/analyze'),ROM=0x08000000;
module.exports=(rom,blocks)=>{
 const h=p=>rom.readUInt16LE(p), known=new Set(blocks.filter(b=>b.key&1).map(b=>b.key-1-ROM));
 const geometries=new Map();
 for(let p=0xc8;p+2<=rom.length;p+=2){
  const op=h(p);
  if((op&0xff00)!==0xd900||(h(p-2)&0xf800)!==0x2800||
   (h(p-4)&0xffc0)!==0x0e00||(h(p-6)&0xffc0)!==0x0600||
   (h(p-8)&0xffc0)!==0x1c40)continue;
  const scan=p+4+2*((op<<24)>>24),advance=p-8;
  if(!known.has(scan)||!known.has(advance))continue;
  for(let entry=scan-4;entry>=Math.max(0xc0,scan-48);entry-=2){
   if((h(entry)&0xf8ff)!==0x2000||(h(entry+2)&0xf8ff)!==0x2001)continue;
   const x=r(rom,{entry:ROM+entry,scan:ROM+scan,advance:ROM+advance,prefixOnly:true});
   if(x.status!=='prefix-diagnostic')continue;
   const k=[x.base,x.count,x.stride,x.slot,x.active].join(':');
   geometries.set(k,x);
  }
 }
 return geometries.size<=8?[...geometries.values()]:[];
};
