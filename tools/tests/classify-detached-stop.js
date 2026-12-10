"use strict";
const assert=require("node:assert/strict");
const {classify}=require("../classify-detached-stop");
const base={version:1,completeGameProven:false,budgetReached:true,coverage:{
    missingRoutes:{examples:[{target:0x08001235,reason:"budget-truncated"}]},
    directBudgetFrontier:{examples:[{target:0x08001235}]}
}};
const stop=(label,pc,mode,tail="")=>[
    "GBA2APK_DETACHED_READY",
    'Exception in thread "main" java.lang.IllegalStateException: '+label+' PC='+pc+' modo='+mode+
        ' CPSR=1f historial=80000c0 800c301 ' + tail,
    "\tat com.gba2apk.game.Game.unsupported(Game.java:1)",
].join("\n");
const branch=stop("bloque sin traducir","8001234","Thumb");
assert.equal(classify(branch,base).classification,"budget-truncated");
assert.equal(classify(branch,base).key,"0x08001235");
const notExact=stop("bloque sin traducir","8001234","ARM");
assert.equal(classify(notExact,base).classification,"block-missing-unclassified");
assert.equal(classify(branch).classification,"block-missing-unclassified");
const rejected={...base,examples:{rejectedDecoderTargets:[{target:0x08001234}]}};
assert.equal(classify(notExact,rejected).classification,"decoder-rejected");
const contradictory={...base,examples:{rejectedDecoderTargets:[{target:0x08001235}]}};
assert.equal(classify(branch,contradictory).classification,"conflicting-audit-samples");
const data=stop("lectura de cartucho no traducida: 0x8012345","8000000","ARM");
assert.equal(classify(data).classification,"cart-data-untranslated");
assert.equal(classify(data+"\n\tat com.gba2apk.game.Game.swi(Game.java:2)").classification,"bios-cart-data-untranslated");
assert.equal(classify(data).address,"0x08012345");
assert.equal(classify(stop("lectura de opcode CRT traducido","3000140","Thumb")).classification,
    "translated-ram-opcode-read-as-data");
const raw=classify(stop("bloque sin traducir","3000140","Thumb","bytesIWRAM=deadbeef"));
assert.equal(raw.domain,"iwram");
assert(!JSON.stringify(raw).includes("deadbeef"));
assert(!JSON.stringify(raw).includes("800c301"));
assert.equal(classify("timeout").classification,"no-recognized-stop");
assert.equal(classify(branch.slice(0,branch.indexOf("\n\tat"))).classification,"no-recognized-stop");
assert.equal(classify(branch+"\n"+branch).classification,"multiple-stops");
assert.equal(classify(stop("bloque sin traducir","8001236","ARM")).classification,"unaligned-stop");
assert.throws(()=>classify(branch,{version:1,completeGameProven:true}),/static AOT/);
console.log("PASS distinguish detached block, exact cap, ROM data, BIOS data and unrelated JVM outcomes");
