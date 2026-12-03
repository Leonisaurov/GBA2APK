'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),analyze=require('./analyze');
const d=process.argv[2];
function run(n,slotExpected){
 const sym=Object.fromEntries([...fs.readFileSync(d+'/'+n+'.symbols','utf8').matchAll(/^([0-9a-f]+) T (\w+)$/gm)]
   .map(m=>[m[2],parseInt(m[1],16)]));
 return analyze(fs.readFileSync(d+'/'+n+'.bin'),{...sym,slotExpected});
}
assert.deepEqual(run('a',12),{status:'validated',indexRange:[0,9],stride:68,activeOffset:21,activeMask:1,slotOffset:12});
assert.deepEqual(run('b',24),{status:'validated',indexRange:[0,11],stride:72,activeOffset:19,activeMask:1,slotOffset:24});
for(const [n,reason] of [['step','induction increment'],['mask','active-bit mask'],['lane','word slot reference'],['branch','wrong branch kind']]){
 assert.deepEqual(run(n,12),{status:'unknown',reason},n);
}
assert.equal(run('a',16).status,'unknown');
console.log('PASS two GNU Thumb bounded affine scheduler descriptors; step/mask/lane/branch refusals');
