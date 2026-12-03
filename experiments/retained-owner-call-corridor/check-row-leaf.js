'use strict';
const assert=require('node:assert/strict'), {inspect}=require('./row-leaf');
const ROM=0x08000000, bw=(address,offset,src)=>0x7000+(offset<<6)+(address<<3)+src,
 hw=(address,offset,src)=>0x8000+(offset<<5)+(address<<3)+src,
 load=(address,offset,dst)=>0x6800+(offset<<4)+(address<<3)+dst,
 store=(address,offset,src)=>0x6000+(offset<<4)+(address<<3)+src;
function fixture(entry,t,body,owner,binding,slot,stride,lane,clear){
 const a=Buffer.alloc(0x800,0xff), value=(ROM+body)|1;
 const mov=(r,k)=>0x2000+(r<<8)+k, set=(p,ops)=>ops.forEach((v,i)=>a.writeUInt16LE(v,p+2*i));
 const branch=entry+8, delta=t-branch-4;
 const start=entry+12, literal=start+6, pool=(literal+4&~3)+16;
 const emit=(p,k)=>a.writeUInt16LE(k,p);
 set(entry,[0xb500|(1<<owner),0x1c00|owner,load(owner,binding,0),mov(1,clear),
  0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047),
  load(owner,binding,2),mov(0,17),hw(2,lane+2,0),0x4b04,store(2,slot,3),
  0xbc00|(1<<owner),0xbc01,0x4700]);
 set(t,[0x1c02,0x3200+lane,bw(2,0,1),0x7803|(2<<3),
  mov(1,6),0x4300|(1<<3)|3,bw(2,1,3),0x4770]);
 a.writeUInt32LE(value,pool);
 emit(body,0x4770);
 return {a,entry,t,value,binding,slot,stride,lane,pool,start,owner,body};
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
