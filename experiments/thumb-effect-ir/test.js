'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const [audit,symbolsFile]=process.argv.slice(2);
const rows=JSON.parse(fs.readFileSync(audit)).thumbEffectFixture;
const get=n=>{
  const s=fs.readFileSync(symbolsFile,'utf8').split('\n').find(l=>l.endsWith(' '+n));
  const pc=parseInt(s,16);
  const a=rows.filter(x=>x.pc===pc);
  assert.equal(a.length,1,n);return a[0];
};
const fields=r=>[r.kind,r.bytes,r.data,r.base,r.writeback,r.baseResult,r.offset];
assert.deepEqual(fields(get('word_store')),['store',4,0,4,false,'unchanged',{kind:'immediate',bytes:12}]);
assert.deepEqual(fields(get('byte_load')),['load',1,1,4,false,'unchanged',{kind:'immediate',bytes:3}]);
assert.deepEqual(fields(get('word_reg_load')),['load',4,4,4,false,'overwritten-by-load',{kind:'register',register:3}]);
assert.deepEqual(fields(get('byte_reg_store')),['store',1,2,4,false,'unchanged',{kind:'register',register:3}]);
for(const n of ['fixture','half_unknown','high_unknown','stack_unknown','multiple_unknown'])
  assert.equal(get(n).kind,'unknown',n);
assert.equal(get('fixture').word & 0xf800,0x4800);
for(const n of ['high_unknown','stack_unknown','multiple_unknown']) assert.match(get(n).reason,/high-register|sp-relative|writeback/);
for(const r of rows)assert.ok(r.isa==='Thumb'&&(r.block&1)===1&&r.pc%2===0);
console.log('PASS four byte-accurate Thumb effect shapes and five fail-closed sites');
