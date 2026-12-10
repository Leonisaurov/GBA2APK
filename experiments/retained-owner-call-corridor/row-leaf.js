'use strict';
// Bounded producer-side evidence only; the caller still owes independently
// proved row extent, owner/row non-aliasing, lifetime, and reachable ingress.
const ROM=0x08000000;
function inspect(rom, entry, slot, stride){
 const fit=(p,n)=>Number.isSafeInteger(p)&&p>=0xc0&&p+n<=rom.length&&!(p&(n-1));
 if(!fit(entry,2)||!Number.isInteger(stride)||stride<8||stride>1024||
    !Number.isInteger(slot)||slot<0||(slot&3)||slot+4>stride)return null;
 const h=p=>rom.readUInt16LE(p), reads=[], writes=[];
 const inRow=(off,n)=>Number.isInteger(off)&&off>=0&&off+n<=stride&&!(off&(n-1));
 const disjoint=(off,n)=>off+n<=slot||off>=slot+4;
 const data=(r,off,n,write,p)=>{
  if(r?.kind!=='row'||!inRow(r.offset+off,n))return false;
  const lane=r.offset+off;
  if(write&&!disjoint(lane,n))return false;
  (write?writes:reads).push({pc:p,offset:lane,bytes:n});return true;
 };
 const row=(offset,reloaded=false)=>({kind:'row',offset,reloaded}), constant=value=>({kind:'constant',value:value>>>0});
 const change=(r,k)=>r?.kind==='constant'?constant(r.value+k):r?.kind==='row'?row(r.offset+k,r.reloaded):null;
 const overlap=(a,end,b,len)=>a<b+len&&b<end;
 const memory=op=>{
  const kind=op&0xf800,byte=kind===0x7000||kind===0x7800,
    half=(op&0xf000)===0x8000;
  if(!byte&&!half&&(op&0xf000)!==0x6000)return null;
  const bytes=byte?1:half?2:4;
  return {off:((op>>>6)&31)*bytes,base:op>>>3&7,r:op&7,bytes,write:!(op&0x800)};
 };
 function walkLeaf(p, args){
  const start=p, v=args.slice(0,4);
  for(let i=0;i<16&&fit(p,2);i++,p+=2){
   const op=h(p), r=op&7,s=op>>>3&7,d=op>>>8&7,m=memory(op);
   if(op===0x4770)return p>start?{end:p+2,v}:null;
   if(m){
    if(m.base>3||m.r>3||!data(v[m.base],m.off,m.bytes,m.write,p))return null;
    if(!m.write)v[m.r]=null;
   }else if((op&0xffc0)===0x1c00&&r<4&&s<4)v[r]=v[s];
   else if((op&0xf800)===0x2000&&d<4)v[d]=constant(op&255); // MOV imm only
   else if((op&0xf800)===0x3000&&d<4)v[d]=change(v[d],op&255);
   else if([0x4000,0x4240,0x4300].includes(op&0xffc0)&&r<4&&s<4){
    // Integer operations destroy pointer provenance even when the result
    // might equal its input numerically.
    const a=v[r],b=v[s],k=op&0xffc0;
    v[r]=k===0x4240&&b?.kind==='constant'?constant(-b.value):
      k!==0x4240&&a?.kind==='constant'&&b?.kind==='constant'?
      constant(k===0x4000?a.value&b.value:a.value|b.value):null;
   }else return null;
  }
  return null;
 }
 const readAt=(p)=>fit(p,2)?h(p):null;
 const save=readAt(entry),move=readAt(entry+2);
 if(move===null||(move&0xfff8)!==0x1c00)return null;
 const owner=move&7;
 if(owner<4||save!==(0xb500|(1<<owner)))return null;
 let p=entry+4;
 const pools=[],absoluteWrites=[];
 const args=[null,null,null,null];
 let ownerOffset=null;
 // Record the pre-call sequence even when absolute and row-local writes
 // interleave. Neither a scalar result nor a literal is a row pointer.
 for(let i=0;i<42&&fit(p,2);i++,p+=2){
  const op=h(p),fmt=op&0xf800,d=op>>>8&7,m=memory(op);
  if(fmt===0xf000)break;
  if(m&&m.r<4){
   if(!m.write&&m.base===owner&&m.bytes===4){
    if(ownerOffset!==null&&m.off!==ownerOffset)return null;
    ownerOffset=m.off;args[m.r]=row(0);
   }else if(m.base<4&&args[m.base]?.kind==='row'){
    if(!data(args[m.base],m.off,m.bytes,m.write,p))return null;
    if(!m.write)args[m.r]=null;
   }else if(m.base<4&&m.write&&m.bytes===2&&args[m.base]?.kind==='literal'&&
       args[m.r]?.kind==='constant'){
    const base=args[m.base].value,at=base+m.off;
    if((base&1)||!(base>=0x02000000&&at<=0x0203fffe||base>=0x03000000&&at<=0x03007ffe)||
       absoluteWrites.length>=8||absoluteWrites.some(e=>e.address===at))return null;
    absoluteWrites.push({pc:p,address:at,bytes:2});
   }else return null;
  }else if(fmt===0x2000&&d<4)args[d]=constant(op&255);
  else if(fmt===0x4800&&d<4){
   const pool=((p+4)&~3)+4*(op&255);
   if(!fit(pool,4))return null;
   args[d]={kind:'literal',value:rom.readUInt32LE(pool)};pools.push(pool);
  }else if((op&0xfe00)===0x1800&&(op&7)<4){
   const dst=op&7,x=args[op>>>3&7],y=args[op>>>6&7];
   // Fixed-width scalar ADD invalidates the destination's pointer fact.
   if(x?.kind==='row'||y?.kind==='row'||x?.kind==='literal'||y?.kind==='literal')return null;
   args[dst]=x?.kind==='constant'&&y?.kind==='constant'?constant(x.value+y.value):null;
  }else return null;
 }
 if(ownerOffset===null||args[0]?.kind!=='row'||args[0].offset!==0)return null;
 if(!fit(p,2)||!fit(p+2,2)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return null;
 const call=p, t=p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047),leaf=walkLeaf(t,args);
 if(!leaf)return null;
 const values=leaf.v.slice();
 p+=4;
 let pub=null;
 for(let i=0;i<20&&fit(p,2);i++,p+=2){
  const op=h(p),d=op>>>8&7,m=memory(op);
  if(m&&m.r<4){
   if(!m.write){
    if(m.base!==owner||m.bytes!==4||m.off!==ownerOffset)return null;
    values[m.r]=row(0,true);
   }else if(m.base<4&&values[m.r]?.kind==='literal'&&values[m.base]?.kind==='row'&&
       values[m.base].reloaded&&values[m.base].offset===0&&m.bytes===4&&m.off===slot){
    pub={site:p,target:values[m.r].value};break;
   }else if(m.base>3||!data(values[m.base],m.off,m.bytes,true,p))return null;
  }else if((op&0xf800)===0x2000&&d<4)values[d]=constant(op&255);
  else if((op&0xf800)===0x4800&&d<4){
   const pool=((p+4)&~3)+4*(op&255);
   if(!fit(pool,4))return null;
   values[d]={kind:'literal',value:rom.readUInt32LE(pool)};pools.push(pool);
  }else return null;
 }
 if(!pub)return null;
 const end=p+8,f=(pub.target&~1)-ROM;
 if(!(pub.target&1)||!fit(f,2)||overlap(entry,end,f,2)||overlap(t,leaf.end,f,2)||
     overlap(entry,end,t,leaf.end-t)||pools.some(x=>overlap(entry,end,x,4)||overlap(t,leaf.end,x,4)||overlap(f,f+2,x,4)))return null;
 // Balanced writer frame: pop saved owner, then original return into r0 or r1.
 const g=readAt(p+4),bx=g===0xbc01?0x4700:g===0xbc02?0x4708:null;
 if(readAt(p+2)!==(0xbc00|(1<<owner))||bx===null||readAt(p+6)!==bx)return null;
 return {entry,call,owner,ownerOffset,slot,stride,reads,writes,absoluteWrites,...pub};
}
module.exports={inspect};
