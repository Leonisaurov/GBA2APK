'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),summarize=require('./summary');
const image=n=>fs.readFileSync(process.argv[2]+'/'+n+'.bin'),
      run=(n,sp=0x03007e00,regs)=>summarize(image(n),0x08000001,sp,regs);
const ok=run(0);
assert.equal(ok.status,'validated');
assert.deepEqual(ok.registers,[4,5,6,7,8,9,10,11]);
assert.deepEqual(run(1),{status:'unknown',reason:'requested-register-not-preserved'});
assert.equal(run(1,undefined,[4,8]).status,'validated');
assert.deepEqual(run(2),{status:'unknown',reason:'store-overlaps-live-stack-lane'});
assert.equal(run(0,0x03000008).status,'unknown');
assert.equal(run(0,0x03007e02).status,'unknown');
const clean=image(0), end=ok.returnSite-0x08000000;
clean.writeUInt16LE(0x4708,end);
assert.deepEqual(summarize(clean,0x08000001,0x03007e00),{status:'unknown',reason:'unsupported-instruction'});
console.log('PASS bounded Thumb preservation; omitted R10, canonical stack alias, bad frame and wrong return rejected');
