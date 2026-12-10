'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const inspect=require('../retained-scheduler-inspector/inspect');
const r=inspect(fs.readFileSync(process.argv[2]));
assert.equal(r.eligible,true,'no closed static receipt');
const e=r.evidence[0];
assert.ok(e.publisher<e.writers[0].pc && e.writers[0].pc<e.separator &&
          e.separator<e.owner.pc && e.owner.pc<e.slot.pc && e.slot.pc<e.pc);
assert.ok(e.owner.base+4===e.owner.canonical && e.slot.base===e.slot.canonical);
const keys={publisher:e.publisher|1,separator:e.separator|1,schedule:e.owner.pc|1,
  worker:e.target,finish:e.resume,owner:e.owner.base,row:e.slot.canonical};
if(process.argv[3]==='--trace') console.log(keys);
else for(const [k,v] of Object.entries(keys)) console.log(v.toString(16), 't', k);
