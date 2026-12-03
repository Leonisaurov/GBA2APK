'use strict';
const fs=require('node:fs'), assert=require('node:assert/strict');
const base=0x08000000;
function load(dir,index){
  const b=fs.readFileSync(dir+'/'+index+'.bin');
  const paths=Object.fromEntries(fs.readFileSync(dir+'/'+index+'.symbols','utf8').split('\n')
    .map(s=>/^\s*([0-9a-f]+) [tT] (\w+)$/.exec(s)).filter(Boolean).map(m=>[m[2],parseInt(m[1],16)]));
  const fit=(pc,bytes)=>Number.isInteger(pc)&&pc>=base&&pc+bytes<=base+b.length&&!(pc&(bytes-1));
  const h=pc=>{if(!fit(pc,2))throw Error('bad halfword location');return b.readUInt16LE(pc-base);};
  const w=pc=>{if(!fit(pc,4))throw Error('bad literal location');return b.readUInt32LE(pc-base);};
  return {paths,h,w};
}
function proof(ok,why){if(!ok)throw Error(why);}
function bl(h,pc){
  const hi=h(pc),lo=h(pc+2);
  proof((hi&0xf800)===0xf000&&(lo&0xf800)===0xf800,'unknown publisher call');
  return pc+4+(((hi&0x7ff)<<21>>21)<<12)+((lo&0x7ff)<<1);
}
// Check only these fixture layouts, not arbitrary Thumb or stack aliases.
function producer(g){
  const {h,w,paths}=g, p=paths.publisher;
  proof(h(p)===0xb510&&h(p+2)===0x1c04,'unsupported owner preserve');
  const callee=bl(h,p+4);
  proof(callee===paths.intermediary,'unexpected BL target');
  const step=h(callee);
  if((step&0xf800)===0x2000&&(step>>>8&7)===4) throw Error('owner register clobbered');
  proof(step===0x2207&&h(callee+2)===0x4770,'unknown callee branch/effect');
  proof(h(p+8)===0x6860,'missing post-call owner row reload');
  const literal=h(p+10);
  proof((literal&0xff00)===0x4900,'unproved callback literal');
  const target=w(((p+14)&~3)+(literal&255)*4);
  proof((target&1)===1&&target-1===paths.worker,'wrong callback target');
  proof(h(p+12)===0x6001&&h(p+14)===0xbd10,'unsupported publication/return');
  return Object.freeze({kind:'publication-candidate',ownerInput:0,ownerPreserved:4,rowOffset:4,
    slotOffset:0,wordBytes:4,requiresSeparateStackOwnership:true});
}
function consumer(g){
  const {h,paths}=g,p=paths.scheduler;
  const op=h(p);
  proof((op&0xf800)===0x6800,'not an ordinary word load');
  proof((op>>>3&7)===0&&(op&7)===1&&h(p+2)===0x4708,'unknown target provenance');
  return Object.freeze({kind:'scheduler-ingress-candidate',rowInput:0,slotOffset:4*(op>>>6&31),wordBytes:4});
}
// This is a role comparison with independently supplied identity, not a grant.
function matches(p,c,publishedRow,sampledRow){
  return p.slotOffset===c.slotOffset&&p.wordBytes===c.wordBytes&&
         publishedRow!==null&&publishedRow===sampledRow;
}
const fixture=load(process.argv[2],0);
const pub=producer(fixture), use=consumer(fixture), row=Object.freeze({kind:'row'});
assert.equal(pub.requiresSeparateStackOwnership,true);
assert.ok(matches(pub,use,row,row));
assert.ok(!matches(pub,use,row,Object.freeze({kind:'row'})));
assert.ok(!matches(pub,use,null,null));
assert.throws(()=>producer(load(process.argv[2],1)),/clobbered/);
assert.throws(()=>producer(load(process.argv[2],2)),/unknown callee branch/);
assert.ok(!matches(pub,consumer(load(process.argv[2],3)),row,row));
assert.ok(!Object.hasOwn(pub,'grant')&&!Object.hasOwn(use,'grant'));
console.log('PASS publisher preserves owner over real BL; separate scheduler candidate; clobber, unknown branch, wrong row and wrong lane refuse');
