"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const [root,dir,row,rom] = process.argv.slice(2);
const report = JSON.parse(fs.readFileSync(path.join(dir,row + ".json")));
const {codeDomains: domains, instructions} = report.coverage;
assert.deepEqual(domains.cartridgeEntryGraph.instructionSitesByMode,
    {arm:instructions.modes.arm.uniqueSites,thumb:instructions.modes.thumb.uniqueSites});
assert.match(domains.scope,/not runtime reachability, live installation/);
assert.match(domains.installedBanks.scope,/requiring an actual matching write/);
const {installedBanks: banks, relocationAliases: aliases} = domains;
const out=path.join(dir,"audited-" + row);
const dispatchKeys = new Set(fs.readdirSync(out).filter(n=>/^JavaBlock\d+\.java$/.test(n)).flatMap(n=>
    [...fs.readFileSync(path.join(out,n),"utf8").matchAll(/^case (0x[a-f0-9]+):/gm)].map(m=>Number(m[1]))));
const planApi = require(path.join(root,"tools/cpuset-bank-audit"));
const plans = planApi.installable(fs.readFileSync(rom));
const noBank = ["plain","relift","rejected"].includes(row);
if (row==="plain" || row==="relift") {
    assert.deepEqual(domains.cartridgeEntryGraph.instructionSitesByMode,{arm:1,thumb:0});
}
if (row==="relift") {
    assert.deepEqual(aliases.blocksByMode,{arm:0,thumb:2});
    assert.deepEqual(aliases.examples,[{key:0x03003581,original:0x08000401},{key:0x03003583,original:0x08000403}]);
    for (const e of aliases.examples) assert.ok(dispatchKeys.has(e.key) && dispatchKeys.has(e.original),e);
} else {
    assert.deepEqual(aliases.blocksByMode,{arm:0,thumb:0});
    assert.deepEqual(aliases.examples,[]);
}
if (noBank) {
    assert.equal(plans.length,0);
    assert.equal(banks.banks,0);
    assert.deepEqual(banks.bankExamples,[]);
    assert.deepEqual(banks.instructionSitesByMode,{arm:0,thumb:0});
    assert.deepEqual(banks.byTransfer,{});
    if(row==="rejected") {
        const rejected=planApi.audit(fs.readFileSync(rom));
        assert.equal(rejected.length,1);
        assert.ok(rejected[0].findings.length || rejected[0].unresolved.length);
        assert.equal(dispatchKeys.has(0x03002101),false);
    }
} else {
    const expected = {
        "exception-0":[0x08000400,0x03002100,32,{arm:3,thumb:1},{"indirect":3,"no-explicit-transfer":1}],
        "exception-1":[0x08000500,0x03002c00,32,{arm:3,thumb:1},{"indirect":3,"no-explicit-transfer":1}],
        "closed-loop-0":[0x08000400,0x03002100,32,{arm:0,thumb:5},{"static-candidate":3,"no-explicit-transfer":2}],
        "armlit-0":[0x08000400,0x03002100,40,{arm:7,thumb:1},{"indirect":3,"no-explicit-transfer":4,"guarded-indirect":1}]
    }[row];
    const [source,destination,bytes,byMode,byTransfer]=expected;
    assert.equal(plans.length,1);
    assert.equal(banks.banks,1);
    assert.deepEqual(banks.bankExamples,[{source,destination,bytes,emittedInstructionSites:byMode.arm+byMode.thumb}]);
    assert.deepEqual(banks.instructionSitesByMode,byMode);
    assert.deepEqual(banks.byTransfer,byTransfer);
    assert.deepEqual(domains.cartridgeEntryGraph.instructionSitesByMode,{arm:2,thumb:14});
    assert.equal(plans[0].source,source);
    assert.equal(plans[0].dest,destination);
    for (const i of plans[0].instructions) assert.ok(dispatchKeys.has((destination+i.offset)|Number(i.thumb)),i);
    if(row.startsWith("exception-")) {
        assert.equal(report.installedRamExceptionReturns.total,1);
        assert.equal(report.installedRamExceptionReturns.sites[0].site,destination+8);
        assert.equal(report.installedRamExceptionReturns.sites[0].proof,"unproved");
    } else assert.equal(report.installedRamExceptionReturns.total,0);
}
assert.equal(banks.missingStaticCandidates,0);
assert.deepEqual(banks.examples,[]);
const baseline=path.join(dir,"previous-" + row + ".json");
if(fs.existsSync(baseline)){
    const old=JSON.parse(fs.readFileSync(baseline));
    assert.equal(old.coverage.codeDomains,undefined);
    delete report.coverage.codeDomains;
    assert.deepEqual(report,old);
}
console.log("PASS code domain report " + row);
