"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const [dir,repo]=process.argv.slice(2);
const crt=require(repo+"/tools/crt-resource-audit");
const isa=require(repo+"/tools/cpuset-bank-audit");
const bank={source:0x08001500,dest:0x03000400,bytes:20,entryPoints:[0x03000400]};
const tests=["late","early","observe","safe-prep","clobber","bad-edge","bad-arm"];
for(const variant of tests){
  const rom=fs.readFileSync(dir+"/"+variant+".gba");
  const proof=isa.classify(rom,bank,true);
  const found=crt.discoverArmStartupBanks(rom).filter(p=>p.wordLoop);
  const ready=crt.proveArmStartupBanks(rom,[]).filter(p=>p.wordLoop);
  if(variant==="bad-arm"){ assert.notEqual(proof.findings.length,0); }
  else{
    assert.deepEqual(proof.findings,[]);
    assert.equal(proof.unclassifiedBytes,0);
    assert.equal(proof.instructions.length,5);
    assert.deepEqual(proof.literals,[]);
  }
  assert.equal(found.length,variant==="early"?1:0);
  assert.equal(ready.length,0);
  // Small independent witness scoped to this authored fixture, not a generic
  // scanner: find the LDR/BL/BX chain and check the uninterrupted copy caller's
  // first instruction kills R0. Never pin these offsets in production.
  const h=p=>rom.readUInt16LE(p), w=p=>rom.readUInt32LE(p);
  const veneer=(p,skip=0)=>{
    const op=h(p),a=h(p+2+skip),b=h(p+4+skip);
    if((op&0xff00)!==0x4b00||(a&0xf800)!==0xf000||(b&0xf800)!==0xf800)return false;
    const pool=((p+4)&~3)+4*(op&255), q=p+6+skip+((a<<21)>>9)+2*(b&2047);
    return pool+4<=rom.length&&q>=0&&q+2<=rom.length&&w(pool)===bank.dest&&h(q)===0x4718;
  };
  const entry=variant==="early"?0x600:0x1200;
  assert.equal(veneer(entry+8,["safe-prep","clobber"].includes(variant)?2:0),variant!=="bad-edge");
  const callerKills=h(0x14a)===0x2000;
  assert.equal(callerKills,variant!=="observe");
  assert.equal(w(0x1510),variant==="bad-arm"?0xe12fff13:0xe12fff1e);
  const evidence={installers:[0x08000140],launchers:[0x08000000+entry+8]};
  const candidate=crt.diagnoseLiteralFreeArmWordBanks(rom,evidence);
  const expected=["late","early","observe","safe-prep"].includes(variant);
  assert.equal(candidate.length,Number(expected));
  if(expected){
    assert.equal(candidate[0].source,bank.source);
    assert.equal(candidate[0].dest,bank.dest);
    assert.equal(candidate[0].armInstructions,5);
    assert.equal(candidate[0].terminalR0,"requires-observability-proof");
    assert.equal(candidate[0].admitted,false);
    assert(!Object.hasOwn(candidate[0],"words")&&!Object.hasOwn(candidate[0],"values"));
  }
  assert.equal(crt.diagnoseLiteralFreeArmWordBanks(rom).length,0);
  assert.equal(crt.diagnoseLiteralFreeArmWordBanks(rom,{...evidence,installers:[0x08000141]}).length,0);
  assert.equal(crt.diagnoseLiteralFreeArmWordBanks(rom,{...evidence,launchers:[0x08000000+entry+10]}).length,0);
  console.log(variant,"leaf proof findings",proof.findings, "unclassified",proof.unclassifiedBytes,"legacy roots",found.length,"admitted",ready.length,"diagnostic",candidate.length);
}

const baseline=fs.readFileSync(dir+"/late.gba");
const anchors={installers:[0x08000140],launchers:[0x08001208]};
const pool=(b,p)=>((p+4)&~3)+4*(b.readUInt16LE(p)&255);
for(const mutate of [
  b=>b.writeUInt16LE(0x4a00|(b.readUInt16LE(0x1208)&255),0x1208), // wrong producer register
  b=>b.writeUInt32LE(bank.dest+4,pool(b,0x1208)), // interior pointer
  b=>b.writeUInt32LE(bank.dest|1,pool(b,0x1208)), // wrong ISA
  b=>b.writeUInt32LE(bank.source+2,pool(b,0x140)), // unaligned source
  b=>b.writeUInt32LE(bank.dest+bank.bytes+4,pool(b,0x144)), // incomplete source span
  b=>b.writeUInt32LE(0xebfffffe,0x150c), // internal BL not a leaf
  b=>b.writeUInt32LE(0xef000005,0x1504), // SYS call not a leaf
  b=>b.writeUInt16LE(0xc902,0x20a), // changed copy load
]){
  const b=Buffer.from(baseline);
  mutate(b);
  assert.equal(crt.diagnoseLiteralFreeArmWordBanks(b,anchors).length,0);
}
