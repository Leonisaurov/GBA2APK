'use strict';
// Diagnostic-only coherence seal; no runtime authorization and no signing key.
const fs=require('node:fs'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const unique=(xs,why)=>{assert.equal(xs.length,1,why);return xs[0];};
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const canonical=x=>x===null || typeof x!=='object' ? x :
  Array.isArray(x)?x.map(canonical):Object.fromEntries(Object.keys(x).sort().map(k=>[k,canonical(x[k])]));
function build(rom,report,ir,java){
  assert.ok(report.eligible,'no static receipt');
  const q=unique(report.evidence,'exactly one inspected path for this recipe');
  assert.equal(q.coherent,true);
  const find=key=>unique(ir.filter(x=>x.key===key&&!x.alias),'unique ordinary block');
  const site=(block,pc)=>unique(block.instructions.filter(x=>x.pc===pc),'effect inside accepted block');
  const pub=find(q.publisher|1), scheduler=find(q.owner.pc|1), sep=find(q.separator|1);
  const write=unique(q.writers,'unique writer');
  const ownerBind=unique(q.owners,'unique owner binding');
  assert.equal(write.canonical,q.slot.canonical);
  assert.equal(ownerBind.canonical,q.owner.canonical);
  assert.equal(write.value,q.target);
  const effect=unique((pub.storeEffects??[]).filter(x=>x.pc===write.pc),'unique typed publishing store');
  assert.equal(effect.block,pub.key);
  assert.equal(effect.isa,'Thumb');
  assert.equal(effect.kind,'store');
  assert.equal(effect.bytes,4,'publication requires a full word');
  assert.equal(effect.encodingBytes,2);
  assert.equal(effect.writeback,false);
  assert.deepEqual(effect.offset,{kind:'immediate',bytes:0});
  const word=rom.readUInt16LE(effect.pc-0x08000000);
  assert.equal(effect.word,word);
  assert.equal(word&0xf800,0x6000);
  assert.equal(effect.base,(word>>>3)&7);
  assert.equal(effect.data,word&7);
  const decodedLoad=(locator)=>{
    const x=unique((scheduler.loadEffects??[]).filter(t=>t.pc===locator.pc),'unique typed scheduler load');
    assert.equal(x.block,scheduler.key);
    assert.equal(x.isa,'Thumb');
    assert.equal(x.encodingBytes,2);
    assert.equal(x.kind,'load');
    assert.equal(x.bytes,4,'scheduler requires a full word');
    assert.equal(x.writeback,false);
    assert.equal(x.offset?.kind,'immediate');
    const half=rom.readUInt16LE(x.pc-0x08000000);
    assert.equal(x.word,half);
    assert.equal(half&0xf800,0x6800);
    assert.equal(x.offset.bytes,4*((half>>>6)&31));
    assert.equal(x.base,(half>>>3)&7);
    assert.equal(x.data,half&7);
    assert.ok(Number.isInteger(locator.base));
    assert.equal(locator.base+x.offset.bytes,locator.canonical,'typed load has the wrong physical lane');
    return x;
  };
  const ownerLoad=decodedLoad(q.owner);
  const slotLoad=decodedLoad(q.slot);
  assert.equal(q.owner.canonical,ownerBind.canonical);
  assert.equal(q.slot.canonical,write.canonical,'scheduler does not reread this publication');
  assert.equal(q.slot.base,write.canonical);
  assert.equal(slotLoad.base,ownerLoad.data,'owner load must feed the slot load');
  // For this one straight-line fixture, adjacent LDRs and the bounded
  // literal/LR staging between the slot read and BX cannot clobber its data.
  assert.equal(slotLoad.pc,ownerLoad.pc+2);
  assert.equal(q.pc,slotLoad.pc+6);
  const ins=pc=>rom.readUInt16LE(pc-0x08000000);
  const stage=ins(slotLoad.pc+2), mov=ins(slotLoad.pc+4), bx=ins(q.pc);
  assert.equal(stage&0xf800,0x4800);
  const scratch=(stage>>>8)&7;
  assert.notEqual(scratch,slotLoad.data);
  assert.equal(mov,0x4686|(scratch<<3),'fixed LR staging without clobber');
  assert.equal(bx,0x4700|(slotLoad.data<<3),'slot load data must feed the BX');
  assert.equal(scheduler.exit?.site,q.pc);
  assert.equal(scheduler.exit?.kind,'dynamic');
  const direct=(from,to,after,why)=>{
    assert.equal(from.successors?.length,1,why+' unique edge');
    const edge=unique(from.successors.filter(x=>x.key===to.key&&x.route?.kind==='encoded-target'),why);
    assert.ok(Number.isInteger(edge.source)&&edge.source>after,'edge follows the effect');
    const branch=ins(edge.source);
    assert.equal(branch&0xf800,0xe000);
    assert.equal(edge.source+4+2*((branch&0x7ff)<<21>>21),to.key&~1);
  };
  direct(pub,sep,effect.pc,'publisher -> separator edge');
  direct(sep,scheduler,sep.key&~1,'separator -> scheduler edge');
  const landing=unique(Object.entries(java).flatMap(([name,text])=>{
    const hits=[...text.matchAll(new RegExp('^case 0x'+pub.key.toString(16)+': (f[0-9]+)\\(g\\); return [0-9]+;', 'gm'))];
    return hits.map(m=>({name,func:m[1],text}));
  }),'unique emitted publisher entry');
  const start=landing.text.indexOf('static void '+landing.func+'(Game g)');
  assert.ok(start>=0,'emitted publisher body absent');
  const next=landing.text.indexOf('static void f',start+12);
  assert.ok(next>start,'bounded publisher body absent');
  const body=landing.text.slice(start,next);
  assert.match(body,/g\.ww\(/);
  assert.match(body,new RegExp('R\\[15\\] = 0x0*'+q.separator.toString(16)+';'));
  return {schema:1,rom:hash(rom),report:hash(JSON.stringify(canonical(report))),
    cfg:hash(JSON.stringify(canonical(ir))), publisher:pub.key, scheduler:scheduler.key,
    typedStore:effect,typedLoads:[ownerLoad,slotLoad],sites:[write.pc,q.owner.pc,q.slot.pc,q.pc],shard:landing.name,body:hash(body),
    files:Object.entries(java).sort(([a],[b])=>a.localeCompare(b)).map(([name,text])=>[name,hash(text)])};
}
function matches(expected,...input){
  try {return JSON.stringify(build(...input))===JSON.stringify(expected);}
  catch {return false;}
}
function files(dir){
  return Object.fromEntries(fs.readdirSync(dir).filter(n=>/^JavaBlock\d+\.java$|^Program\.java$/.test(n))
    .map(n=>[n,fs.readFileSync(dir+'/'+n,'utf8')]));
}
module.exports={build,matches,files};
