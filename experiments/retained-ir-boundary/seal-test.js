'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const inspect=require('../retained-scheduler-inspector/inspect');
const {build,matches,files}=require('./certificate');
const p=process.argv[2];
const load=n=>{
 const rom=fs.readFileSync(p+'/'+n+'.gba');
 const ir=JSON.parse(fs.readFileSync(p+'/'+n+'.json')).retainedFixtureBoundary;
 return [rom,inspect(rom),ir,files(p+'/'+n)];
};
const [rom,report,ir,java]=load('clean');
const seal=build(rom,report,ir,java);
assert.ok(matches(seal,rom,report,ir,java));
assert.ok(!matches(seal,...load('escaped')));
assert.throws(()=>build(...load('escaped')),/no static receipt/);
const badEdge=structuredClone(ir);
badEdge.find(b=>b.key===seal.publisher).successors=[];
assert.throws(()=>build(rom,report,badEdge,java),/publisher -> separator edge/);
assert.ok(!matches(seal,rom,report,badEdge,java));
const badExit=structuredClone(ir);
badExit.find(b=>b.key===seal.scheduler).exit.kind='direct';
assert.ok(!matches(seal,rom,report,badExit,java));
const body={...java,[seal.shard]:java[seal.shard].replace('g.ww(','g.wh(')};
assert.notEqual(body[seal.shard],java[seal.shard]);
assert.ok(!matches(seal,rom,report,ir,body));
const duplicate={...java,"JavaBlock99.java":java[seal.shard]};
assert.ok(!matches(seal,rom,report,ir,duplicate));
const mutation=Buffer.from(rom); mutation[mutation.length-1]^=1;
assert.ok(!matches(seal,mutation,report,ir,java));
console.log('PASS static receipt bound to one ordinary emitted publisher + CFG seal; six substitutions rejected');

const [brom,breport,bir,bjava]=load('byte');
assert.equal(breport.eligible,false);
assert.deepEqual(bir.find(x=>x.key===seal.publisher).storeEffects.map(x=>x.bytes),[1]);
assert.ok(!matches(seal,brom,breport,bir,bjava));
const narrowed=structuredClone(ir);
narrowed.find(x=>x.key===seal.publisher).storeEffects[0].bytes=1;
assert.throws(()=>build(rom,report,narrowed,java),/publication requires a full word/);
const aliased=structuredClone(ir);
aliased.find(x=>x.key===seal.publisher).alias=true;
assert.ok(!matches(seal,rom,report,aliased,java));
console.log('PASS compiler-owned typed STR bridge; original STRB, narrowed witness, missing edge and alias refused; no Java changes');

assert.equal(seal.typedLoads.length,2);
assert.deepEqual(seal.typedLoads.map(x=>x.bytes),[4,4]);
for (const n of ['wrong-lane','unknown-branch']) {
  const x=load(n);
  assert.equal(x[1].eligible,false);
  assert.ok(!matches(seal,...x));
}
const shifted=structuredClone(ir);
shifted.find(b=>b.key===seal.scheduler).loadEffects[1].offset.bytes+=4;
assert.ok(!matches(seal,rom,report,shifted,java));
const unknown=structuredClone(ir);
const b=unknown.find(b=>b.key===seal.publisher).successors[0].key;
unknown.find(x=>x.key===b).successors[0].route.kind='unknown';
assert.ok(!matches(seal,rom,report,unknown,java));
console.log('PASS typed LDR owner-slot-to-BX chain; wrong lane and unknown branch rejected');
