"use strict";
const assert=require("node:assert/strict");
const {copyArguments}=require("../thumb-provenance");
const b=Buffer.alloc(0x200),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p);
const load=(p,r,q)=>h(p,0x4800|(r<<8)|((q-((p+4)&~3))>>>2));
load(0x100,2,0x140);load(0x102,0,0x144);load(0x104,1,0x148);
w(0x140,0x04000008);w(0x144,0x08000180);w(0x148,0x03000000);
assert.deepEqual(copyArguments(b,0x106,[0,1,2]),{source:"literal",choices:[
    {start:0x100,args:[0x08000180,0x03000000,0x04000008],pools:[0x140,0x144,0x148]}
]});
h(0x106,0x3010);
assert.deepEqual(copyArguments(b,0x108,[0,1,2]).choices[0].args,[0x08000190,0x03000000,0x04000008]);
load(0x104,1,0x230);
assert.equal(copyArguments(b,0x108,[0,1,2]).choices.length,0);
assert.deepEqual(copyArguments(b,0x109,[0,1,2]).choices,[]);
assert.deepEqual(copyArguments(b,0x108,[0,1,1]).choices,[]);

h(0x100,0x2001);h(0x102,0xd002);h(0x104,0x2102);h(0x106,0x2203);
h(0x108,0xe001);h(0x10a,0x2104);h(0x10c,0x2205);h(0x10e,0x46c0);
const split=copyArguments(b,0x110,[0,1,2]);
assert.equal(split.source,"branch-alternatives");
assert.deepEqual(split.choices.map(x=>x.args),[[1,2,3],[1,4,5]]);
h(0x104,0x4700);
assert.deepEqual(copyArguments(b,0x110,[1,2]),{source:"branch-alternatives",choices:[]});
console.log("PASS literal provenance, derived arguments and indivisible branch alternatives");

const {returnTransfer}=require("../thumb-provenance");
const call=0x100,leaf=0x180,delta=leaf-call-4;
h(call,0xf000|((delta>>12)&2047));h(call+2,0xf800|((delta>>1)&2047));
h(leaf,0x2008);h(leaf+2,0x4770);
h(0x104,0x3003);h(0x106,0x46c0);h(0x108,0x4700);
assert.equal(returnTransfer(b,call,call).value,11);
h(0x104,0x4800); // PC-relative word overlaps the transfer instruction.
assert.equal(returnTransfer(b,call,call),null);
h(0x104,0xd000); // Even a branch to the transfer is not straight-line proof.
assert.equal(returnTransfer(b,call,call),null);
console.log("PASS leaf return summary rejects overlapping literals and conditional return prefixes");
