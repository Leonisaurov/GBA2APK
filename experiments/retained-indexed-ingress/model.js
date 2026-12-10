'use strict';
// Non-runtime contract. Identity and effects are modeled trusted host events.
const u32=x=>Number.isSafeInteger(x)&&x>=0&&x<=0xffffffff;
function lane(a){
 if(!u32(a))return null;
 if(a>>>24===2)return 0x02000000+(a&0x3ffff);
 if(a>>>24===3)return 0x03000000+(a&0x7fff);
 return null;
}
function span(a,n){
 if(!u32(a)||!Number.isSafeInteger(n)||n<1||n>65536||!u32(a+n-1))return null;
 const lo=lane(a);
 return lo!==null&&lane(a+n-1)===lo+n-1 ? {lo,end:lo+n} : null;
}
const overlaps=(a,b)=>a.lo<b.end&&b.lo<a.end;
function bindingSpans(b, row, stride){
 if(!b||typeof b!=='object')return null;
 const names=['ownerRow','ownerTask','taskActive','taskCallback','taskOwnerLow','taskOwnerHigh'];
 const sizes=[4,1,1,4,2,2], sources=[];
 for(let i=0;i<names.length;i++){
  const a=b[names[i]],size=sizes[i],s=span(a,size);
  if(!s||(a&(size-1))||overlaps(s,{lo:row,end:row+stride})||sources.some(p=>overlaps(p,s)))return null;
  sources.push(s);
 }
 return sources;
}
function create(entries) {
 const descriptors=new Map(), owned=new Map(), publications=new WeakMap(), samples=new WeakMap();
 for(const e0 of entries){
  const e={...e0}, whole=span(e.base,e.count*e.stride);
  if(typeof e.key!=='string'||descriptors.has(e.key)||!whole||
     !Number.isSafeInteger(e.count)||e.count<1||
     !Number.isSafeInteger(e.stride)||e.stride<8||(e.stride&3)||(e.base&3)||
     !Number.isSafeInteger(e.slot)||e.slot<0||(e.slot&3)||e.slot+4>e.stride||
     !Number.isSafeInteger(e.active)||e.active<0||e.active>=e.stride||
     (e.active>=e.slot&&e.active<e.slot+4))throw Error('invalid modeled scheduler descriptor');
  descriptors.set(e.key,Object.freeze(e));
 }
 const current=i=>owned.get(i.row);
 function indexed(entry,index,raw){
  const d=descriptors.get(entry);
  if(!d||!Number.isSafeInteger(index)||index<0||index>=d.count)return null;
  const address=d.base+index*d.stride;
  const row=span(address,d.stride);
  if(!row||raw!==address)return null; // only the selected entry's own, proved raw alias
  return {d,row:row.lo,slot:row.lo+d.slot,active:row.lo+d.active};
 }
 function activate(entry,index,raw,owner,task,binding){
  const i=indexed(entry,index,raw);
  if(!i||typeof owner!=='object'||owner===null||typeof task!=='object'||task===null)return false;
  const dependencies=bindingSpans(binding,i.row,i.d.stride);
  if(!dependencies)return false;
  // Same raw identity or same values do not carry a generation into a replacement.
  owned.set(i.row,{...i,owner,task,dependencies,epoch:{},slotEpoch:{},activeEpoch:{},live:true});
  return true;
 }
 function deactivate(entry,index,raw){
  const i=indexed(entry,index,raw),r=i&&current(i);
  if(r){r.live=false;r.activeEpoch={};}
 }
 function store(raw,width){
  const s=span(raw,width);
  if(!s){owned.clear();return;}
  for(const r of owned.values()){
   // Binding writes end the generation. The same owner objects or unchanged
   // bytes cannot establish a new generation without an observed activation.
   if(r.dependencies.some(p=>overlaps(p,s)))r.live=false;
   if(s.lo<r.slot+4&&r.slot<s.end)r.slotEpoch={};
   if(s.lo<r.active+1&&r.active<s.end)r.activeEpoch={};
  }
 }
 function commitAllocation(entry,event,owner,task,binding){
  // A guest may publish even the one-past-arena failure result. Observe
  // the real write first so a failed reuse cannot leave an older lease live.
  if(!event||!u32(event.field)||!Number.isInteger(event.width)||event.width<1)return 'unproved-write';
  store(event.field,event.width);
  if((event.field&3)||event.width!==4)return 'unproved-write';
  const d=descriptors.get(entry), actual=span(event.field,4), expected=span(binding?.ownerRow,4);
  if(!d||!actual||!expected||actual.lo!==expected.lo||(binding.ownerRow&3))return 'unproved-binding';
  if(event.index===d.count)return 'exhausted';
  if(event.rowActive!==true||!activate(entry,event.index,event.rawRow,owner,task,binding))return 'unproved-row';
  return 'activated';
 }
 function publish(entry,index,raw,owner,task,target){
  const i=indexed(entry,index,raw),r=i&&current(i);
  if(!r?.live||r.owner!==owner||r.task!==task||r.slot!==i.slot||!u32(target)||!(target&1))return null;
  // This model consumes a trusted publication event, not an arbitrary guest register claim.
  r.slotEpoch={};
  const t=Object.freeze({});publications.set(t,{...r,target});return t;
 }
 function sample(incoming, index, raw, observedActive, observedTarget){
  // An ambiguous path is never rewritten as a known scheduler ingress.
  if(!Array.isArray(incoming)||incoming.length!==1||observedActive!==true||!u32(observedTarget))return null;
  const i=indexed(incoming[0],index,raw),r=i&&current(i);
  if(!r?.live||r.slot!==i.slot||r.active!==i.active)return null;
  const t=Object.freeze({});samples.set(t,{...r,scheduler:i.d.key,target:observedTarget});return t;
 }
 function corroborate(pub,sample){
  const p=publications.get(pub),s=samples.get(sample),r=s&&current(s);
  if(!p||!s||!r?.live||p.row!==s.row||p.owner!==s.owner||p.task!==s.task||
     p.slot!==s.slot||p.active!==s.active||p.target!==s.target||
     ![p,s].every(x=>x.epoch===r.epoch&&x.slotEpoch===r.slotEpoch&&x.activeEpoch===r.activeEpoch))return false;
  return true; // diagnostic only; no one-shot dispatch token produced here
 }
 return {activate,deactivate,store,commitAllocation,publish,sample,corroborate};
}
module.exports=create;
