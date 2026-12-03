"use strict";
const assert=require("node:assert/strict"), {fixture}=require("./fixture"), {admit}=require("./queue-hook");
for(const shift of [0,32]){
  const b=fixture(shift),call=0x08000140+shift,src=0x6b4-shift;
  assert.equal(admit(b,call).limit,1536+shift);
  for (const i of [0,191,192,196,200,204]) {
    const q=Buffer.from(b);q[src+i]=1;
    assert.throws(()=>admit(q,call),/not empty/);
  }
  const z=Buffer.from(b);z.writeUInt32LE(0,src+208);
  assert.throws(()=>admit(z,call),/invalid typed queue budget/);
}
console.log("PASS empty-record and zero-state shape negatives");
