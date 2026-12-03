'use strict';
const assert=require('node:assert/strict'), {inspect}=require('./row-leaf');
const ROM=0x08000000, bw=(address,offset,src)=>0x7000+(offset<<6)+(address<<3)+src,
 hw=(address,offset,src)=>0x8000+(offset<<5)+(address<<3)+src,
 load=(address,offset,dst)=>0x6800+(offset<<4)+(address<<3)+dst,
 store=(address,offset,src)=>0x6000+(offset<<4)+(address<<3)+src;
function fixture(entry,t,body,owner,binding,slot,stride,lane,clear,prelude=false){
 const a=Buffer.alloc(0x800,0xff), value=(ROM+body)|1;
 const mov=(r,k)=>0x2000+(r<<8)+k, set=(p,ops)=>ops.forEach((v,i)=>a.writeUInt16LE(v,p+2*i));
 const initial=entry+4+(prelude?12:0),branch=initial+4, delta=t-branch-4;
 const start=entry+12, literal=start+6, pool=(literal+4&~3)+16;
 const relocatedPool=prelude?pool+12:pool;
 const emit=(p,k)=>a.writeUInt16LE(k,p);
 set(entry,[0xb500|(1<<owner),0x1c00|owner]);
 const pools=[relocatedPool+4,relocatedPool+8],lanes=[0x02000120,0x03000258];
 if(prelude){
  for(let i=0;i<2;i++){
   const at=entry+4+6*i;
   set(at,[0x4900|((pools[i]-((at+4)&~3))/4),mov(2,15+i),hw(1,2*i,2)]);
   a.writeUInt32LE(lanes[i]-2*i,pools[i]);
  }
 }
 set(initial,[load(owner,binding,0),mov(1,clear),
  0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047),
  load(owner,binding,2),mov(0,17),hw(2,lane+2,0),0x4b04,store(2,slot,3),
  0xbc00|(1<<owner),0xbc01,0x4700]);
 set(t,[0x1c02,0x3200+lane,bw(2,0,1),0x7803|(2<<3),
  mov(1,6),0x4300|(1<<3)|3,bw(2,1,3),0x4770]);
 a.writeUInt32LE(value,relocatedPool);
 emit(body,0x4770);
 return {a,entry,t,value,binding,slot,stride,lane,pool:relocatedPool,start:branch+4,owner,body,pools,lanes};
}
function good(x){
 const expected=inspect(x.a,x.entry,x.slot,x.stride);
 assert.ok(expected);
 assert.equal(expected.target,x.value);assert.equal(expected.ownerOffset,x.binding);
 assert.equal(expected.owner,x.owner);assert.equal(expected.slot,x.slot);
 assert.deepEqual(expected.reads.map(({offset,bytes})=>[offset,bytes]),[[x.lane,1]]);
 assert.deepEqual(expected.writes.map(({offset,bytes})=>[offset,bytes]),[[x.lane,1],[x.lane+1,1],[x.lane+2,2]]);
 return expected;
}
function bad(x,at,op){
 const copy=Buffer.from(x.a);copy.writeUInt16LE(op,at);
 assert.equal(inspect(copy,x.entry,x.slot,x.stride),null);
}
for(const x of [fixture(0xe0,0x232,0x314,4,12,4,48,20,2),
               fixture(0x418,0x320,0x150,6,28,32,64,12,5)]){
 good(x);
 bad(x,x.t+2,0x3200+x.slot); // leaf writes the callback byte
 bad(x,x.t+2,0x3200+x.stride); // leaf writes next row
 bad(x,x.t+4,bw(1,0,1)); // scalar is not a row pointer
 bad(x,x.t+4,bw(x.owner,0,1)); // owner alias is not a leaf-row pointer
 bad(x,x.t+6,0x4778); // no altered ISA / PC
 bad(x,x.t+14,0xe000); // unproved continuation
 bad(x,x.start,load(x.owner,x.binding+4,2)); // reloaded a different owner field
 bad(x,x.start+4,hw(2,x.slot+2,0)); // caller's halfword overlaps the slot
 bad(x,x.start+8,store(2,x.slot+4,3)); // adjacent literal store is not publication
 bad(x,x.start+10,0xbc80); // restore different saved register
 const unsigned=Buffer.from(x.a);unsigned.writeUInt32LE(x.value&~1,x.pool);
 assert.equal(inspect(unsigned,x.entry,x.slot,x.stride),null);
 const aliased=Buffer.from(x.a);aliased.writeUInt32LE(ROM+x.t+1,x.pool);
 assert.equal(inspect(aliased,x.entry,x.slot,x.stride),null);
}
console.log('PASS row-local helper with paired return; both row layouts and distinct rejected effects');
const x=fixture(0x430,0x348,0x184,5,24,8,48,24,3,true);
assert.deepEqual(good(x).absoluteWrites.map(({address,bytes})=>[address,bytes]),x.lanes.map(a=>[a,2]));
bad(x,x.entry+8,bw(1,0,2)); // unknown absolute effect class
bad(x,x.entry+8,hw(x.owner,0,2)); // store base lost provenance
for(const [i,address] of [[0,0x04000000],[0,0x02000121],[1,x.lanes[0]-2]]){
 const modified=Buffer.from(x.a);modified.writeUInt32LE(address,x.pools[i]);
 assert.equal(inspect(modified,x.entry,x.slot,x.stride),null);
}
console.log('PASS bounded prelude reports exact absolute RAM effects; MMIO, misalignment and repeated lane refuse');
for(const [entry,helper,work,owner] of [[0x220,0x350,0x402,4],[0x2c4,0x160,0x52a,7]]){
 const b=Buffer.alloc(0x800,0xff), h=(p,v)=>b.writeUInt16LE(v,p),
   binding=16,slot=8,lane=24,field=0x02004414+owner*4,ps=entry+0x48,leaf=ROM+work+1;
 const lit=(p,r,a)=>0x4800|(r<<8)|((a-((p+4)&~3))/4);
 const branch=entry+26,delta=helper-branch-4;
 [0xb500|(1<<owner),0x1c00|owner,load(owner,binding,0),0x2200,hw(0,16,2),
  lit(entry+10,3,ps),0x221f,hw(3,0,2),load(owner,binding,0),0x8801|(16<<5),
  0x1889,hw(0,18,1),0x210a,0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047),
  load(owner,binding,1),lit(entry+32,0,ps+4),store(1,slot,0),
  0xbc00|(1<<owner),0xbc01,0x4700].forEach((v,i)=>h(entry+2*i,v));
 [0x1c02,0x3200+lane,bw(2,0,1),0x4770].forEach((v,i)=>h(helper+2*i,v));
 b.writeUInt32LE(field,ps);b.writeUInt32LE(leaf,ps+4);h(work,0x4770);
 const s=inspect(b,entry,slot,48);
 assert.equal(s?.target,leaf);
 assert.deepEqual(s.reads.map(x=>x.offset),[16]);
 assert.deepEqual(s.writes.map(x=>x.offset),[16,18,lane]);
 assert.deepEqual(s.absoluteWrites.map(x=>x.address),[field]);
 for(const [at,op] of [[entry+8,hw(0,slot,2)],[entry+16,load(owner,binding+4,0)],
    [entry+18,0x8800|(16<<5)],[entry+22,hw(3,18,1)],[entry+24,0x200a]]){
    const other=Buffer.from(b);other.writeUInt16LE(op,at);assert.equal(inspect(other,entry,slot,48),null);
 }
}
console.log('PASS relocated interleaved row and absolute pre-call effects, early slot and owner changes rejected');
