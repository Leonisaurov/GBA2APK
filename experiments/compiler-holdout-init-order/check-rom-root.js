"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const {discover}=require("./rom-root"),base=0x08000000;
const rom=fs.readFileSync(process.argv[2]),plans=discover(rom);
assert.equal(plans.length,2);
const [pre,init]=plans;
assert.ok(pre.lo>init.lo&&init.hi===pre.lo&&pre.compare<init.compare);
function pool(p){return ((p+4)&~3)+4*(rom.readUInt16LE(p)&255);}
const to=pool(pre.compare-base-4),from=pool(pre.compare-base-2);
const shared=Buffer.from(rom);shared.writeUInt32LE(init.lo,from);shared.writeUInt32LE(init.hi,to);
assert.equal(discover(shared).length,0,"two loops sharing same table must not acquire independent ownership");
const overlap=Buffer.from(rom);overlap.writeUInt32LE(init.lo+4,from);
assert.ok([init.lo+4,pre.lo,pre.lo+4].every(p=>(overlap.readUInt32LE(p-base)&1)===1));
assert.equal(discover(overlap).length,0,"partially overlapping tables of separately valid Thumb callbacks");
const badCaller=Buffer.from(rom);const entry=8+((badCaller.readUInt32LE(0)<<8)>>6);
badCaller.writeUInt32LE(0xe1a0e00e,entry+8);
assert.equal(discover(badCaller).length,0,"detached literal pool alone is not a caller");
console.log((pre.compare|1),pre.cur,pre.endReg,pre.lo,pre.hi,pre.reg);
