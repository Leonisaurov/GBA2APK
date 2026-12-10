'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const [a,sym,gen]=process.argv.slice(2);
const rows=JSON.parse(fs.readFileSync(a)).thumbEffectFixture;
const symbols=Object.fromEntries(fs.readFileSync(sym,'utf8').trim().split('\n').map(l=>{
  const [pc,,n]=l.trim().split(/\s+/);return [n,parseInt(pc,16)];
}));
const get=n=>{
  const rowsAt=rows.filter(r=>r.pc===symbols[n]);
  assert.equal(rowsAt.length,1,n);
  return rowsAt[0];
};
for(const [name,kind,rd,offset,signed,odd] of [
  ['load_imm','load',0,{kind:'immediate',bytes:6},false,'aligned-half-rotate-right-8'],
  ['store_imm','store',1,{kind:'immediate',bytes:10},false,'aligned-half-write'],
  ['load_reg','load',2,{kind:'register',register:3},false,'aligned-half-rotate-right-8'],
  ['store_reg','store',1,{kind:'register',register:3},false,'aligned-half-write'],
  ['signed_reg','load',4,{kind:'register',register:3},true,'addressed-byte-sign-extend']
]){
  const r=get(name);
  assert.deepEqual([r.isa,r.kind,r.bytes,r.base,r.data,r.offset,r.writeback,r.signed,r.accessByAddressParity.odd],
    ['Thumb',kind,2,4,rd,offset,false,signed,odd]);
  assert.equal(r.baseResult,rd===4?'overwritten-by-load':'unchanged');
}
assert.equal(get('pc_unknown').kind,'unknown');
assert.equal(get('sp_unknown').kind,'unknown');
const java=fs.readFileSync(gen+'/JavaBlock0.java','utf8').replace(/\/\*.*?\*\//gs,'');
for(const [m,n] of [['ldrh',2],['ldrsh',1],['wh',2]])
  assert.equal([...java.matchAll(new RegExp('g\\.'+m+'\\(','g'))].length,n);
console.log('PASS five original Thumb halfword effects; odd behavior stays distinct; PC and SP unknown');
