'use strict';
// Inventory only; no emitter or acceptance authority.
const {inspect}=require('../retained-owner-call-corridor/row-leaf');
module.exports=(rom,blocks,typedTaskRoots,arenas)=>{
 if(!Buffer.isBuffer(rom)||!Array.isArray(blocks)||blocks.length>65536||
  !(typedTaskRoots instanceof Set)||typedTaskRoots.size>4096||!Array.isArray(arenas)||arenas.length>8)
  return {count:0,unknown:'invalid-or-over-limit',rows:[]};
 const ROM=0x08000000, index=new Map(blocks.map(x=>[x.key,x]));
 const acceptable=a=>{
   if(!a||a.status!=='prefix-diagnostic'||!Number.isSafeInteger(a.base)||
      !Number.isInteger(a.count)||a.count<1||a.count>255||
      !Number.isInteger(a.stride)||a.stride<8||a.stride>128||(a.stride&3)||
      !Number.isInteger(a.slot)||a.slot<4||a.slot+4>a.stride||(a.slot&3)||
      !Number.isInteger(a.active)||a.active<0||a.active>=a.stride||
      a.active>=a.slot&&a.active<a.slot+4||(a.base&3))return false;
   const end=a.base+a.stride*a.count;
   return a.base>=0x02000000&&end<=0x02040000||
       a.base>=0x03000000&&end<=0x03008000;
 };
 if(index.size!==blocks.length||!arenas.every(acceptable))
   return {count:0,unknown:'ambiguous-input',rows:[]};
 const rowArg=require('./row-argument'),ownerOffsets=new Map(),pending=[],leaves=new Map(),visited=new Set(), todo=[...typedTaskRoots].map(k=>[k,0,0]);
 for(let i=0;i<todo.length;i++){
  if(i>=16000)return {count:0,unknown:'path-budget',rows:[]};
  const [k,tables,depth]=todo[i],eid=k*2+tables,b=index.get(k);
  if(!b||visited.has(eid)||depth>12)continue;
  visited.add(eid);
  if(tables===1&&(k&1))for(const arena of arenas){
   const p=inspect(rom,(k&~1)-ROM,arena.slot,arena.stride);
   if(!p||p.absoluteWrites.some(e=>e.address<arena.base+arena.stride*arena.count&&arena.base<e.address+e.bytes))continue;
   const old=leaves.get(p.target);
   if(old&&old.entry!==p.entry)return {count:0,unknown:'ambiguous-writer',rows:[]};
   leaves.set(p.target,p);
   if(!ownerOffsets.has(arena))ownerOffsets.set(arena,new Set());
   ownerOffsets.get(arena).add(p.ownerOffset);
  }
  for(const e of b.succs??[]){
   if(tables===1&&e.auditRoute?.kind==='encoded-target'&&e.thumb&&e.auditDirect?.site>=0x08000008){
      const p=e.auditDirect.site-ROM,h=q=>rom.readUInt16LE(q);
      if(p+4<=rom.length&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800)
       for(let q=p-2;q>=p-8;q-=2){
        const x=h(q),r=x>>>8&7;
        if((x&0xf838)===0x6800||(x&0xf804)===0x6800){pending.push({entry:e.addr-ROM,at:q});break;}
        if((x&0xf800)!==0x2000||r<1||r>3)break;
       }
     }
   if(e.auditRoute?.kind==='encoded-target'||
     (e.local&&e.addr===b.continuation?.addr))todo.push([e.addr|Number(e.thumb),tables,depth+1]);
   else if(!tables&&e.thumb&&e.typedThumbTable?.fallback!=null&&
      e.typedThumbTable.transferEntryUnproved===false&&
      e.addr!==(e.typedThumbTable.fallback&~1)&&(e.addr|1)!==k&&
      b.auditExit?.kind!=='return')
     todo.push([e.addr|Number(e.thumb),1,depth+1]);
  }
 }
 for(const {entry,at} of pending)for(const arena of arenas){
  const p=rowArg(rom,entry,arena,at);
  if(p&&ownerOffsets.get(arena)?.has(p.ownerOffset)){
   const old=leaves.get(p.target);
   if(old&&old.entry!==p.entry)return {count:0,unknown:'ambiguous-writer',rows:[]};
   if(!old)leaves.set(p.target,p);
  }
 }
 if(leaves.size>8)return {count:0,unknown:'candidate-budget',rows:[]};
 return {count:leaves.size,rows:[...leaves.values()],visited:visited.size,arenaCount:arenas.length};
};
