"use strict";
const assert = require("node:assert/strict"), {fixture} = require("./fixture");

function inspect(b) {
    const h = p => b.readUInt16LE(p), w = p => b.readUInt32LE(p);
    const rom=0x08000000, ewram=0x02000000, size=456;
    const arm = 8 + ((w(0)<<8)>>6);
    if (w(0)>>>24!==0xea || arm<0xc0 || arm+20>b.length ||
        w(arm)!==0xe59f0004 || w(arm+4)!==0xe59f3004 || w(arm+8)!==0xe12fff13)
        throw new Error("unexpected boot");
    const object=w(arm+12), thumb=(w(arm+16)&~1)-rom;
    if (!(w(arm+16)&1) || thumb<0xc0 || thumb+24>b.length ||
        h(thumb)!==0x0007 || h(thumb+2)!==0x003a ||
        h(thumb+4)>>>8!==0x32 || h(thumb+8)>>>8!==0x32)
        throw new Error("unexpected constructor entry");
    const first=object+(h(thumb+4)&255)+(h(thumb+8)&255), load=h(thumb+6);
    if (load>>>8!==0x4b) throw new Error("source is not a PC literal");
    const literal=((thumb+10)&~3)+4*(load&255);
    if (literal<thumb+24 || literal+4>b.length) throw new Error("invalid literal");
    const source=w(literal)-rom;
    if ((source&3) || source<literal+4 || source+36>b.length)
        throw new Error("source must be complete read-only ROM");
    if ((object&3) || object<ewram || object+size>ewram+0x40000 ||
        first+36!==object+size) throw new Error("instance range or layout");
    const writes=[];
    const width = mask => mask.toString(2).replace(/0/g,"").length;
    let read=source, write=first;
    for (let p=thumb+10;p<thumb+22;p+=4) {
        const list = h(p)&255;
        if (h(p)>>>8!==0xcb || h(p+2)>>>8!==0xc2 ||
            list!==(h(p+2)&255) || width(list)!==3 || list&0x0c)
            throw new Error("invalid transfer register list");
        for (let j=0;j<width(list);j++,read+=4,write+=4) writes.push([write,b.readInt32LE(read)]);
    }
    if (h(thumb+22)!==0xe7fe) throw new Error("unexpected write past fixture");
    return {source, first, writes};
}

for (const [variant,source,object] of [[0,0x220,0x02000140],[1,0x364,0x02000294]]) {
    const b=fixture(variant), r=inspect(b);
    assert.equal(r.source,source);
    assert.deepEqual(r.writes, [7,-12,0,-1,15,-9,0x1100013,42,0x07654321].map((n,i)=>[object+420+4*i,n]));
    const arm=8+((b.readUInt32LE(0)<<8)>>6), thumb=(b.readUInt32LE(arm+16)&~1)-0x08000000, literal=((thumb+10)&~3)+4*(b.readUInt16LE(thumb+6)&255);
    for (const [at,value,bytes,error] of [[literal,0x02002220,4,/read-only/],
        [literal,0x080007e0,4,/read-only/],[arm+12,object+1,4,/instance/],
        [arm+12,0x0203fff0,4,/instance/],[thumb+8,0x32fe,2,/instance/],
        [thumb+12,0xc207,2,/transfer/],[thumb+22,0xc223,2,/write past/]]) {
        const bad=Buffer.from(b);
        if(bytes===2)bad.writeUInt16LE(value,at);else bad.writeUInt32LE(value,at);
        assert.throws(()=>inspect(bad),error);
    }
}
console.log("PASS: two relocated Thumb presets of nine signed/raw fields; endpoint, alignment and transfer negatives");
