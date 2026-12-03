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
