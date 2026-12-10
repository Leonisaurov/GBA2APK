'use strict';
const assert=require('node:assert/strict'),create=require('./model');
const d={key:'main',base:0x02003000,count:8,stride:20,slot:4,active:17};
const mirror={...d,key:'alternate-mirror',base:0x02043000};
const other={...d,key:'other-layout',slot:8};
assert.throws(()=>create([{...d,base:0x0203fff0}]),/invalid/);
assert.throws(()=>create([d,{...d}]),/invalid/);
assert.throws(()=>create([{...d,active:5}]),/invalid/);
const m=create([d,mirror,other]), index=3, raw=d.base+index*d.stride, alt=mirror.base+index*d.stride;
const oldOwner={},oldTask={},newOwner={},newTask={}, target=0x08000241;
const binding={ownerRow:0x02001000,ownerTask:0x0200100a,taskActive:0x03001000,
 taskCallback:0x03001004,taskOwnerLow:0x0300100a,taskOwnerHigh:0x0300100c};
assert.equal(m.activate('main',index,raw,oldOwner,oldTask),false);
assert.equal(m.activate('main',index,raw,oldOwner,oldTask,{...binding,ownerRow:alt+4}),false);
assert.equal(m.activate('main',index,raw,oldOwner,oldTask,{...binding,taskOwnerHigh:0x0300900a}),false);
assert.equal(m.activate('main',index,raw,oldOwner,oldTask,{...binding,taskOwnerHigh:0x0300100d}),false);
assert.ok(m.activate('main',index,raw,oldOwner,oldTask,binding));
const p=m.publish('main',index,raw,oldOwner,oldTask,target);
const s=m.sample(['main'],index,raw,true,target);
assert.ok(m.corroborate(p,s));
assert.ok(m.corroborate(p,m.sample(['alternate-mirror'],index,alt,true,target)));
assert.equal(m.sample(['main'],index,alt,true,target),null);
assert.equal(m.sample(['main','alternate-mirror'],index,raw,true,target),null);
assert.equal(m.sample(['unknown'],index,raw,true,target),null);
assert.equal(m.sample(['other-layout'],index,raw,true,target),null);
assert.equal(m.sample(['main'],index+1,raw,true,target),null);
assert.equal(m.sample(['main'],d.count,raw,true,target),null);
assert.equal(m.sample(['main'],index,raw+1,true,target),null);
assert.equal(m.sample(['main'],index,raw,false,target),null);
assert.equal(m.corroborate(p,m.sample(['main'],index,raw,true,target+2)),false);
assert.equal(m.corroborate({...p},s),false);
m.store(alt+12,4);assert.ok(m.corroborate(p,s));
m.deactivate('main',index,raw);
assert.equal(m.corroborate(p,s),false);
assert.ok(m.activate('main',index,raw,newOwner,newTask,binding)); // Same row/activity/target, new incarnation.
const p2=m.publish('main',index,raw,newOwner,newTask,target);
const s2=m.sample(['main'],index,raw,true,target);
assert.equal(m.publish('main',index,raw,oldOwner,oldTask,target),null);
assert.equal(m.corroborate(p,s2),false);
assert.equal(m.corroborate(p2,s),false);
assert.ok(m.corroborate(p2,s2));
m.store(alt+5,1); // a same-value byte rewrite is still a write
assert.equal(m.corroborate(p2,s2),false);
const p3=m.publish('main',index,raw,newOwner,newTask,target),s3=m.sample(['main'],index,raw,true,target);
assert.ok(m.corroborate(p3,s3));
m.store(alt+17,1);assert.equal(m.corroborate(p3,s3),false);
// Even the same owner/task objects cannot reuse old evidence after a new activation.
m.activate('main',index,raw,newOwner,newTask,binding);
assert.equal(m.corroborate(p3,m.sample(['main'],index,raw,true,target)),false);
// Owner pointer reconstruction, task link and lifecycle stores are independent
// of the callback's own slot. Include both halves and physical mirror aliases.
const hits=[[0x02041003,1],[0x0204100a,1],[0x03009000,1],
 [0x03009006,2],[0x0300900b,1],[0x0300900c,2]];
for(const [address,width] of hits){
 assert.ok(m.activate('main',index,raw,newOwner,newTask,binding));
 const before=m.publish('main',index,raw,newOwner,newTask,target);
 const sampled=m.sample(['main'],index,raw,true,target);
 m.store(0x03009008,2); // adjacent scratch, not either half of the task owner pointer
 assert.ok(m.corroborate(before,sampled));
 m.store(address,width);
 assert.equal(m.corroborate(before,sampled),false);
 assert.equal(m.sample(['main'],index,raw,true,target),null);
 assert.equal(m.publish('main',index,raw,newOwner,newTask,target),null);
 assert.ok(m.activate('main',index,raw,newOwner,newTask,binding));
 assert.equal(m.corroborate(before,m.sample(['main'],index,raw,true,target)),false);
}
assert.equal(Object.hasOwn(m,'dispatch'),false);
// An allocator may store one-past-end on failure. Treat the committed
// binding lane as a real invalidation, not a successful generation.
const event={index,rawRow:raw,field:0x02041000,width:4,rowActive:true};
assert.equal(m.commitAllocation('main',event,newOwner,newTask,binding),'activated');
const ca=m.publish('main',index,raw,newOwner,newTask,target),cs=m.sample(['main'],index,raw,true,target);
assert.ok(m.corroborate(ca,cs));
const otherIndex=4,otherRow=d.base+otherIndex*d.stride;
const otherBinding=Object.fromEntries(Object.entries(binding).map(([key,value])=>[key,value+0x20]));
assert.equal(m.commitAllocation('main',{...event,index:otherIndex,rawRow:otherRow,field:event.field+0x20},
 oldOwner,oldTask,otherBinding),'activated');
const ca2=m.publish('main',otherIndex,otherRow,oldOwner,oldTask,target),cs2=m.sample(['main'],otherIndex,otherRow,true,target);
assert.ok(m.corroborate(ca2,cs2));
assert.equal(m.commitAllocation('main',{...event,index:d.count,rawRow:d.base+d.count*d.stride},
 newOwner,newTask,binding),'exhausted');
assert.equal(m.corroborate(ca,cs),false);
assert.ok(m.corroborate(ca2,cs2));
assert.equal(m.commitAllocation('main',{...event,index:d.count,rawRow:raw},newOwner,newTask,binding),'exhausted');
assert.equal(m.commitAllocation('main',{...event,field:event.field+4},newOwner,newTask,binding),'unproved-binding');
assert.equal(m.commitAllocation('main',{...event,rowActive:false},newOwner,newTask,binding),'unproved-row');
assert.equal(m.commitAllocation('main',{...event,rawRow:raw+d.stride},newOwner,newTask,binding),'unproved-row');
assert.equal(m.commitAllocation('main',event,newOwner,newTask,binding),'activated');
assert.equal(m.corroborate(ca,m.sample(['main'],index,raw,true,target)),false);
const pc=m.publish('main',index,raw,newOwner,newTask,target),sc=m.sample(['main'],index,raw,true,target);
assert.ok(m.corroborate(pc,sc));
assert.equal(m.commitAllocation('main',{...event,field:event.field+1,width:1},newOwner,newTask,binding),'unproved-write');
assert.equal(m.corroborate(pc,sc),false);
console.log('PASS indexed scheduler evidence; physical aliases, split owner binding, ABA and uncertain entry checked');
