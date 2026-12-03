"use strict";
const assert=require("node:assert/strict");
const {crtByteCoverage}=require("../translation-audit");
assert.deepEqual(crtByteCoverage(20,[0,4,16],[[9,0],[9,1],[16,0],[14,0]]),{
    representedByteLanes:14,unrepresentedByteLanes:6,unrepresentedRangeCount:3,
    unrepresentedRangeExamples:[{offset:8,bytes:1},{offset:10,bytes:4},{offset:15,bytes:1}]
});
assert.deepEqual(crtByteCoverage(0,[]),{representedByteLanes:0,unrepresentedByteLanes:0,
    unrepresentedRangeCount:0,unrepresentedRangeExamples:[]});
assert.equal(crtByteCoverage(80,[]).unrepresentedByteLanes,80);
const striped=crtByteCoverage(100,[],Array.from({length:50},(_,i)=>[2*i,0]));
assert.equal(striped.unrepresentedRangeCount,50);
assert.equal(striped.unrepresentedRangeExamples.length,24);
assert.throws(()=>crtByteCoverage(4,[1]),/unaligned/);
assert.throws(()=>crtByteCoverage(4,[4]),/outside/);
assert.throws(()=>crtByteCoverage(4,[],[[-1]]),/outside/);
assert.throws(()=>crtByteCoverage(4,[],[[4]]),/outside/);
console.log("PASS CRT audit distinguishes typed words, exact byte lanes, duplicates, and uncovered ranges");
