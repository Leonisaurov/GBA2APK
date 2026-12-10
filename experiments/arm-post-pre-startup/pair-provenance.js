"use strict";
// Synthetic proof contract, not a decoder, compiler, owner grant or Zig model.
// Inputs are events already authenticated by a hypothetical producer.
const assert = require("node:assert/strict");
function admit(events) {
  const [layout, loads, call, branch, field] = events ?? [];
  if (events?.length !== 5 || layout.kind!=="mapped-object" ||
      loads.kind!=="decoded-load-pair" || call.kind!=="retired-direct-call" ||
      branch.kind!=="retired-indirect-branch" || field.kind!=="width-proof") return false;
  if (layout.pointerWidth!==4 || layout.region!=="canonical-data" ||
      layout.objectSize!==8 || !layout.mapBoundToArtifact ||
      loads.width!==4 || loads.owner!==layout.descriptorOwner ||
      loads.firstOffset!==0 || loads.secondOffset!==4 ||
      loads.context!==layout.object || loads.callback!==layout.callback ||
      call.contextFrom!==loads.contextToken || call.callbackFrom!==loads.callbackToken ||
      branch.callIdentity!==call.identity || branch.target!==layout.callback ||
      branch.mode!==layout.mode || call.epoch!==layout.epoch || branch.epoch!==call.epoch ||
      field.contextFrom!==loads.contextToken || field.instructionOwner!==layout.callback) return false;
  // Demonstrate one synthetic access to the second aligned word only.
  return field.offset===4 && field.width===4 && field.effect==="read-write" && field.offset+field.width<=layout.objectSize;
}
const symbols = {descriptor:{},ctx:{},callback:{},cToken:{},fToken:{},identity:{}};
const e=[
 {kind:"mapped-object",pointerWidth:4,region:"canonical-data",objectSize:8,mapBoundToArtifact:true,
  descriptorOwner:symbols.descriptor,object:symbols.ctx,callback:symbols.callback,mode:"Thumb",epoch:3},
 {kind:"decoded-load-pair",width:4,owner:symbols.descriptor,firstOffset:0,secondOffset:4,
  context:symbols.ctx,callback:symbols.callback,contextToken:symbols.cToken,callbackToken:symbols.fToken},
 {kind:"retired-direct-call",contextFrom:symbols.cToken,callbackFrom:symbols.fToken,identity:symbols.identity,epoch:3},
 {kind:"retired-indirect-branch",callIdentity:symbols.identity,target:symbols.callback,mode:"Thumb",epoch:3},
 {kind:"width-proof",contextFrom:symbols.cToken,instructionOwner:symbols.callback,offset:4,width:4,effect:"read-write"},
];
assert.equal(admit(e),true);
const bad=[
 [0,{mapBoundToArtifact:false,algorithm:"DefaultPrng",seed:0}],
 [0,{region:"data-alias"}],[1,{width:2}],[1,{owner:{}}],[1,{secondOffset:8}],
 [2,{contextFrom:{}}],[2,{callbackFrom:{}}],[3,{callIdentity:{},forgedLR:true}],
 [3,{target:{}}],[3,{mode:"ARM"}],[3,{epoch:4}],[4,{instructionOwner:{}}],
 [4,{width:8}],[4,{offset:8}],[4,{effect:"unknown"}],
];
for (const [i,p] of bad) assert.equal(admit(e.map((r,j)=>j===i?{...r,...p}:r)),false);
console.log("PASS synthetic pair provenance: one scoped field, "+bad.length+" refusals");
