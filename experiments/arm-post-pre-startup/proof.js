"use strict";
// Standalone synthetic admission contract, not used by the recompiler.
// The caller proof/CFG fields here are obligations, not a binary front end.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const rom = fs.readFileSync("fixture.gba");
const symbols = Object.fromEntries(fs.readFileSync("symbols","utf8").trim().split("\n").map(line => {
  const [addr,,name] = line.trim().split(/\s+/);
  return [name, parseInt(addr,16)];
}));
const base=0x08000000, ramLo=0x03000000, ramHi=0x03008000, MAX=4096;
const ops=[0xe3c22003,0xe2411004,0xe0802002,0xe1500002,0x012fff1e,0xe4903004,0xe5a13004,0xeafffffa];
function admit(witness) {
  const {source,destination,size,helper,callTarget,callerProven,dataOnly,otherOwners} = witness;
  if (!callerProven || !dataOnly || callTarget!==helper ||
      ![source,destination,size,helper].every(x=>Number.isSafeInteger(x)&&x>=0&&x<=0xffffffff)) return null;
  const at=helper-base;
  if ((helper&3)||at<0||at+32>rom.length||!ops.every((word,i)=>word===rom.readUInt32LE(at+4*i))) return null;
  // Intentionally reject nonzero residual sizes: observed helper floors them, but a typed data proof cannot silently drop them.
  if (((source|destination|size)&3)||size>MAX) return null;
  const sourceEnd=source+size, destinationEnd=destination+size;
  if (source<base||sourceEnd>base+rom.length||
      destination<ramLo||destinationEnd>ramHi||destination>=ramHi||
      sourceEnd>0xffffffff||destinationEnd>0xffffffff) return null;
  const overlaps=(a,z,b,y)=>a<y&&b<z&&a<z&&b<y;
  if (overlaps(source,sourceEnd,destination,destinationEnd)||
      overlaps(source,sourceEnd,helper,helper+32)||
      otherOwners.some(([x,z])=>overlaps(destination,destinationEnd,x,z))) return null;
  return {kind:size ? "data-read-plan" : "no-copy", words:size/4};
}
const w={source:symbols.__data_rom,destination:0x03000100,size:12,helper:symbols.copy_words,
         callTarget:symbols.copy_words,callerProven:true,dataOnly:true,otherOwners:[]};
assert.deepEqual(admit(w),{kind:"data-read-plan",words:3});
assert.deepEqual(admit({...w,size:0}),{kind:"no-copy",words:0});
const negatives=[
 ["overlap with other owner",{otherOwners:[[w.destination+4,w.destination+16]]}],
 ["same canonical input and destination",{destination:w.source}],
 ["source overlaps helper",{source:w.helper}],
 ["ROM alias",{source:0x0a000000+w.source-base}],
 ["IWRAM mirror",{destination:0x03008100}],
 ["MMIO",{destination:0x04000000}],
 ["misaligned source",{source:w.source+1}],
 ["misaligned target",{destination:w.destination+2}],
 ["residual bytes",{size:7}],["residual fewer than one word",{size:3}],
 ["destination crosses bank",{destination:0x03007ffc}],
 ["source extends past file",{source:base+rom.length-4}],
 ["wrap",{destination:0xfffffffc}],
 ["different destination of BL",{callTarget:w.helper+4}],
 ["caller not proved",{callerProven:false}],
 ["untyped/mixed content",{dataOnly:false}],
 ["aligned wrong helper bytes",{helper:w.helper+4,callTarget:w.helper+4}],
];
for(const [name,patch] of negatives) assert.equal(admit({...w,...patch}),null,name);
console.log("PASS original ARM helper admission: bounded data and zero; "+negatives.length+" refusals");
