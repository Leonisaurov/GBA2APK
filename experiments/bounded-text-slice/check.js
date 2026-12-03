"use strict";
const a = require("node:assert/strict");

// Isolated composition proof. Input is a synthetic, already-classified
// instruction receipt. It does NOT discover roots or classify a ROM.
function certify({row, owner, pointer, wrapper, sink}) {
    const u32 = n => Number.isSafeInteger(n) && n >= 0 && n <= 0xffffffff;
    const interval = (start,bytes) => {
        a.ok(u32(start) && Number.isSafeInteger(bytes) && bytes > 0 &&
            start + bytes <= 2**32, "invalid or overflowing interval");
        return [start,start + bytes];
    };
    const contains = (outer, inner) => outer[0] <= inner[0] && inner[1] <= outer[1];
    const destination = interval(row.vma,row.bytes);
    interval(row.lma,row.bytes);
    const allowed = interval(owner.start,owner.bytes);
    a.ok(contains(destination,allowed), "declared span outside CRT row");
    a.equal(pointer.source,"literal-plus-offset");
    a.ok(u32(pointer.base) && u32(pointer.offset));
    const active = interval(pointer.base + pointer.offset,pointer.length);
    a.ok(contains(allowed,active), "pointer/length exceeds declared owner");
    // For all cursors k in [0,length], child=(base+k,length-k).
    // For all loop indices i in [0,childLength), k+i < length.
    a.deepEqual(wrapper,{
        cursorDomain:"0<=cursor<=length", nextBase:"base+cursor",
        nextLength:"length-cursor", path:"verified-argument-transfer"
    },"wrapper must preserve exact containment");
    a.deepEqual(sink,{
        indexDomain:"0<=index<length", load:"byte[base+index]",
        controlByte:10, controlAction:"advance-line"
    },"sink must read only one owned byte per iteration");
    const from = row.lma + (active[0]-row.vma), to = from + pointer.length;
    const firstWord = Math.ceil(from/4)*4, endWord = Math.floor(to/4)*4;
    const completeWordStarts = [];
    // Fixture cap; the certificate need not allocate storage by array size.
    a.ok(pointer.length <= 256);
    for (let at=firstWord; at<endWord; at+=4) completeWordStarts.push(at);
    const uncoveredLanes = [];
    for (let at=Math.floor(from/4)*4; at<Math.ceil(to/4)*4; at++)
        if (at<from || at>=to) uncoveredLanes.push(at);
    return {destination:active,source:[from,to],completeWordStarts,uncoveredLanes,
        proves:"interval composition only", writers:"unknown", escape:"unknown",
        encoding:"unknown", admitsAccess:false};
}

// Entirely original witness: a seven-byte owner starts three bytes into
// an aligned object; it shares both boundary words with numeric neighbors.
const sample = {
    row:{vma:0x02000100,lma:0x08002000,bytes:64},
    owner:{start:0x02000107,bytes:7},
    pointer:{source:"literal-plus-offset",base:0x02000104,offset:3,length:7},
    wrapper:{cursorDomain:"0<=cursor<=length",nextBase:"base+cursor",
        nextLength:"length-cursor",path:"verified-argument-transfer"},
    sink:{indexDomain:"0<=index<length",load:"byte[base+index]",controlByte:10,
        controlAction:"advance-line"}
};
const result = certify(sample);
a.deepEqual(result.source,[0x08002007,0x0800200e]);
a.deepEqual(result.completeWordStarts,[0x08002008]);
a.deepEqual(result.uncoveredLanes,[0x08002004,0x08002005,0x08002006,0x0800200e,0x0800200f]);
a.throws(()=>certify({...sample,pointer:{...sample.pointer,length:8}}),/exceeds declared owner/);
a.throws(()=>certify({...sample,wrapper:{...sample.wrapper,nextLength:"length-cursor+1"}}),/containment/);
a.throws(()=>certify({...sample,sink:{...sample.sink,indexDomain:"0<=index<=length"}}),/one owned byte/);
a.throws(()=>certify({...sample,sink:{...sample.sink,load:"word[base+index]"}}),/one owned byte/);
for (let k=0;k<=sample.pointer.length;k++) {
    const length = sample.pointer.length-k;
    for (let i=0;i<length;i++) a.ok(sample.owner.start+k+i < result.destination[1]);
}
a.equal(result.admitsAccess,false);
console.log(JSON.stringify(result));
