'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),join=require('./join');
for(const v of ['closed','dynamic']){
  const p=process.argv[2]+'/'+v;
  const symbols=Object.fromEntries(fs.readFileSync(p+'.symbols','utf8').trim().split('\n').map(l=>{
    const [pc,,n]=l.trim().split(/\s+/);return [n,parseInt(pc,16)];
  }));
  const rows=JSON.parse(fs.readFileSync(p+'.json')).thumbEffectFixture;
  const report=join(rows,symbols.fixture,symbols.join);
  assert.deepEqual(report.offset,{kind:'immediate',bytes:12});
  assert.deepEqual(report.candidates,v==='closed'?[
    {producer:symbols.left,register:4,value:16},{producer:symbols.right,register:4,value:32}
  ]:[{producer:symbols.left,register:4,value:16}]);
  assert.equal(report.status,v==='closed'?'candidate-set':'unknown');
  assert.deepEqual(report.reasons,v==='closed'?[]:['dynamic-incoming-not-closed']);
  console.log(v,JSON.stringify(report));
}
