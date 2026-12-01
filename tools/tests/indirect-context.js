"use strict";
const assert=require("node:assert/strict"),audit=require("../translation-audit"),ctx=audit.thumbTargetContext;
assert.deepEqual(ctx(0x4710,null),{register:2,preceding:"block-entry"});
assert.equal(ctx(0x4710,0x681a).preceding,"memory-load");
assert.equal(ctx(0x4710,0x6819).preceding,"no-adjacent-writer");
assert.equal(ctx(0x4710,0x601a).preceding,"no-adjacent-writer");
assert.equal(ctx(0x4710,0x4a00).preceding,"pc-relative-load");
assert.equal(ctx(0x4710,0x9a00).preceding,"stack-load");
assert.equal(ctx(0x4710,0xbc04).preceding,"stack-load");
assert.equal(ctx(0x4710,0xc804).preceding,"multiple-load");
assert.equal(ctx(0x46c7,0x4680).preceding,"register-move");
assert.equal(ctx(0x4710,0x3200).preceding,"immediate-or-arithmetic");
assert.equal(ctx(0x4487,0x2000),null);
const block=(key,preceding)=>({key,succs:[],auditExit:{kind:"dynamic",family:"bx-register",site:0x8000106,
    targetContext:ctx(0x4710,preceding)}});
const result=audit({entry:0x8000101,budget:50,discarded:new Set(),
    blocks:[block(0x8000101,0x681a),block(0x8000105,0x681a),block(0x8000107,null)]});
const s=result.coverage.indirectTransfers.thumbRegisterContext;
assert.equal(s.sites,1);
assert.deepEqual(s.byContext,{"thumb.bx-register/r0-r3/block-entry":{emittedSites:1,entryReachableSites:0},
    "thumb.bx-register/r0-r3/memory-load":{emittedSites:1,entryReachableSites:1}});
console.log("PASS adjacent writer categories are scoped to the jump register and preserve split-site reachability");
