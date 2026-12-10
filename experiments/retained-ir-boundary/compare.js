'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict');
const inspect=require('../retained-scheduler-inspector/inspect');
const root=process.argv[2];
for(const name of ['clean','escaped']){
  const p=root+'/'+name;
  const report=inspect(fs.readFileSync(p+'.gba'));
  const q=report.evidence[0];
  assert.equal(report.evidence.length,1);
  assert.equal(report.eligible,name==='clean');
  if(name==='escaped')assert.equal(q.escapes.length,1);
  const audit=JSON.parse(fs.readFileSync(p+'.json','utf8'));
  const ir=audit.retainedFixtureBoundary;
  const locate = pc=>ir.find(b=>b.instructions.some(x=>x.pc===pc));
  for(const pc of [q.owners[0].pc,q.writers[0].pc,q.owner.pc,q.slot.pc,q.pc])
    assert.ok(locate(pc),'recognized site in compiler '+pc);
  assert.equal(locate(q.pc).exit.kind,'dynamic');
  assert.equal(locate(q.pc).exit.site,q.pc);
  assert.ok(locate(q.writers[0].pc).successors.length!==0,'publisher exits');
  const workerEmitted=fs.readdirSync(p).filter(n=>/^JavaBlock\d+\.java$/.test(n))
    .some(n=>new RegExp('^case 0x'+q.target.toString(16)+':','m')
      .test(fs.readFileSync(p+'/'+n,'utf8')));
  assert.equal(workerEmitted,true,'ordinary emission is not ownership');
  // This is an adapter plan, never consumed by compiler or runtime.
  const candidate=report.eligible && workerEmitted ? {publication:q.writers[0],owner:q.owner,slot:q.slot,bx:q.pc} : null;
  assert.equal(!!candidate,name==='clean');
  console.log(JSON.stringify({name,workerEmitted,privatePlan:!!candidate,
    schedulerExit:locate(q.pc).exit.kind,escapeStores:q.escapes.length}));
}
