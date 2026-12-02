"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const [dir,repo]=process.argv.slice(2);
const crt=require(repo+"/tools/crt-resource-audit");
const isa=require(repo+"/tools/cpuset-bank-audit");
const bank={source:0x08001500,dest:0x03000400,bytes:20,entryPoints:[0x03000400]};
const tests=["late","early","observe","bad-edge","bad-arm"];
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
  const veneer=(p)=>{
    const op=h(p),a=h(p+2),b=h(p+4);
    if((op&0xff00)!==0x4b00||(a&0xf800)!==0xf000||(b&0xf800)!==0xf800)return false;
    const pool=((p+4)&~3)+4*(op&255), q=p+6+((a<<21)>>9)+2*(b&2047);
    return pool+4<=rom.length&&q>=0&&q+2<=rom.length&&w(pool)===bank.dest&&h(q)===0x4718;
  };
  const entry=variant==="early"?0x600:0x1200;
  assert.equal(veneer(entry+8),variant!=="bad-edge");
  const callerKills=h(0x14a)===0x2000;
  assert.equal(callerKills,variant!=="observe");
  assert.equal(w(0x1510),variant==="bad-arm"?0xe12fff13:0xe12fff1e);
  const fixtureAdmissible=veneer(entry+8)&&callerKills&&proof.findings.length===0&&proof.unclassifiedBytes===0;
  assert.equal(fixtureAdmissible,variant==="late"||variant==="early");
  console.log(variant,"leaf proof findings",proof.findings, "unclassified",proof.unclassifiedBytes,"legacy roots",found.length,"admitted",ready.length);
}
