'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict'), inspect=require('./inspect');
const run=n=>inspect(fs.readFileSync(process.argv[2]+'/'+n+'.gba'));
const clean=run('clean');
assert.equal(clean.eligible,true);
const [c]=clean.evidence;
assert.equal(clean.evidence.length,1);
assert.equal(c.writers.length,1);
assert.equal(c.owners.length,1);
assert.equal(c.owners[0].value,c.slot.canonical);
assert.ok(c.owners[0].pc<c.writers[0].pc && c.writers[0].pc<c.owner.pc &&
          c.owner.pc<c.slot.pc && c.slot.pc<c.pc);
const orig=run('original');
assert.equal(orig.eligible,false);
assert.equal(orig.evidence.filter(x=>x.coherent).length,1);
assert.equal(orig.evidence.filter(x=>x.writers.length===2).length,2);
assert.ok(orig.evidence.some(x=>x.writers.some(w=>w.raw!==w.canonical)));
for (const name of ['escape','unknown','cycle','rebind']) {
  const r=run(name);
  assert.equal(r.eligible,false,name);
  if (name==='escape' || name==='unknown') assert.equal(r.evidence[0].escapes.length,1);
  if (name==='cycle') assert.equal(r.evidence[0].why,'cycle before scheduler');
  if (name==='rebind') assert.equal(r.evidence[0].owners.length,2);
}
console.log('PASS: clean + original branch/direct/mirror + escaped owner + unknown + cycle + owner rebind');

const ok=run('stm-disjoint');
assert.equal(ok.eligible,true);
assert.deepEqual(ok.evidence[0].multiWrites.map(({canonical,register,value,writeback})=>[canonical,register,value,writeback]),
 [[0x02003204,1,1,0x0200320c],[0x02003208,2,7,0x0200320c]]);
for(const [name,beat,alias] of [['stm-slot-first',0,false],['stm-slot-second-mirror',1,true]]) {
  const n=run(name); assert.equal(n.eligible,false,name);
  const e=n.evidence[0]; assert.equal(e.writers.length,2);
  assert.equal(e.writers[1].beat,beat);
  assert.equal(e.writers[1].value,e.writers[0].value);
  assert.equal(e.writers[1].raw!==e.writers[1].canonical,alias);
}
const after=run('stm-writeback');
assert.equal(after.eligible,false);
assert.equal(after.evidence[0].writers.length,2);
assert.equal(after.evidence[0].writers[1].raw,0x02003200);
for(const [name,reason] of [['stm-empty','empty list'],['stm-base-in-list','base in list'],
 ['stm-unknown','unproved base'],['stm-unknown-source','unproved source value'],
 ['stm-wrap','bank/alias boundary'],['stm-overflow','unproved base']]) {
  const n=run(name); assert.equal(n.eligible,false,name);
  assert.equal(n.evidence[0].why,'STMIA '+reason);
}
console.log('PASS STMIA disjoint ordered beats and writeback; overlapping slot aliases and six invalid forms rejected');

const neighbor=run('push-neighbor');
assert.equal(neighbor.eligible,true);
assert.deepEqual(neighbor.evidence[0].multiWrites.map(({canonical,register,value,writeback})=>[canonical,register,value,writeback]),
 [[0x02003204,1,7,0x02003204],[0x02003208,2,9,0x02003204]]);
const lr=run('push-lr');
assert.equal(lr.eligible,true);
assert.deepEqual(lr.evidence[0].multiWrites.map(({register,value})=>[register,value]),[[1,7],[14,11]]);
for (const [name,beat,raw] of [['push-slot-direct',0,0x02003200],['push-slot-mirror',1,0x02043200]]) {
  const r=run(name); assert.equal(r.eligible,false);
  const [first,last]=r.evidence[0].writers;
  assert.equal(r.evidence[0].writers.length,2);
  assert.equal(last.kind,'thumb-push');
  assert.equal(last.beat,beat); assert.equal(last.raw,raw);
  assert.equal(last.canonical,first.canonical); assert.equal(last.value,first.value);
}
const writeback=run('push-writeback');
assert.equal(writeback.eligible,false);
assert.equal(writeback.evidence[0].writers.length,2);
assert.deepEqual(writeback.evidence[0].multiWrites.map(x=>x.canonical),[0x02003204,0x02003208,0x02003200]);
for(const [name,why] of [['push-empty','empty list'],['push-unknown-sp','unproved SP'],
 ['push-unknown-value','unproved source value'],['push-wrap','bank/alias boundary'],['push-unaligned','unproved SP']]) {
  const r=run(name); assert.equal(r.eligible,false);
  assert.equal(r.evidence[0].why,'PUSH '+why);
}
console.log('PASS bounded PUSH disjoint/ordered/LR, canonical/mirrored slot beats and five fail-closed forms');
