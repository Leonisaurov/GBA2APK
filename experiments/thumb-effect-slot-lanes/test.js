'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),inspect=require('./analyze');
const [audit,sym,java]=process.argv.slice(2);
const rows=JSON.parse(fs.readFileSync(audit)).thumbEffectFixture;
const s=Object.fromEntries(fs.readFileSync(sym,'utf8').trim().split('\n').map(l=>{
  const [pc,,n]=l.trim().split(/\s+/);return [n,parseInt(pc,16)];
}));
const get=n=>rows.find(r=>r.pc===s[n]);
assert.equal(get('publication').bytes,4);
const slot=0x02003200;
const args={rows,start:s.window,query:s.write_byte,slot};
const result=inspect(args);
assert.deepEqual(result,{barrier:true,results:[{reason:'unknown-base'},{lane:slot+1,reason:'physical-overlap'}]});
const neighbor={...args,slot:slot+4};
assert.deepEqual(inspect(neighbor),{barrier:true,results:[{reason:'unknown-base'},{lane:slot+1,reason:'disjoint'}]});
assert.match(fs.readFileSync(java+'/JavaBlock0.java','utf8'),new RegExp('^case 0x'+(s.worker|1).toString(16)+':','m'));
console.log('PASS an emitted callback is not admitted: mirrored same-byte partial overlap and unresolved incoming base');
