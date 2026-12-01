"use strict";
// Test harness for a candidate implementation, not a reference to the
// compiler under test. candidate exports prove({words,entry,extra,bx,base}).
const assert=require("node:assert/strict"),path=require("node:path"),cases=require("./stack-provenance-cases");
const candidate=process.argv[2]&&process.argv[2]!=="--call-summaries"?path.resolve(process.argv[2]):"../../thumb-stack-provenance";
const prove=require(candidate).prove,summary=process.argv.includes("--call-summaries");
for(const test of cases)for(const base of [0x08000200,0x08001542]){
    const input={...test,extra:test.extra||[],base};
    const expected=summary&&test.withCallSummary?test.withCallSummary:test.want;
    assert.equal(prove(input),expected,test.id+" @ "+base.toString(16));
}
console.log("PASS "+(2*cases.length)+" positive/negative SP-LR provenance vectors");
