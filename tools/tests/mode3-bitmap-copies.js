"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),m=require("../mode3-bitmap-copies");
const ROM=0x08000000;
const pixels=[[0x7c00,0x001f,0x03e0,0x5c00,0x4567,0x4222],[0x7fff,0x0011,0x0022,0x0033]];
function fixture(shift){
    const b=Buffer.alloc(0x700),h=(p,v)=>b.writeUInt16LE(v,p+shift),w=(p,v)=>b.writeUInt32LE(v>>>0,p+shift);
    b.writeUInt32LE((0xea000000|((0xc0+shift-8)>>2))>>>0,0);b[0xb2]=0x96;
    w(0xc0,0xe59fd008);w(0xc4,0xe59f0008);w(0xc8,0xe12fff10);
    w(0xd0,0x03007f00);w(0xd4,ROM+0x101+shift);
    const bl=(p,d)=>{const x=(d-p-4)>>1;h(p,0xf000|((x>>11)&2047));h(p+2,0xf800|(x&2047));};
    h(0x100,0x2101);h(0x102,0x2202);h(0x104,0x480e);bl(0x106,0x200);
    h(0x10a,0x4f0e);h(0x10c,0x2106);h(0x10e,0x1c38);h(0x110,0x2205);bl(0x112,0x200);
    h(0x116,0x4b0c);h(0x118,0x6818);h(0x11a,0x2800);h(0x11c,0xd000);h(0x11e,0xe006);
    h(0x120,0x1c38);h(0x122,0x2108);h(0x124,0x2207);bl(0x126,0x200);
    h(0x12a,0xe7fe);h(0x12e,0xe7fe);
    w(0x140,ROM+0x400+shift);w(0x144,ROM+0x410+shift);w(0x148,0x03000200);
    m.blitterShape().forEach((v,i)=>h(0x200+2*i,v));
    for(const [i,[p,width,height]] of [[0x400,3,2],[0x410,4,1]].entries()){
        h(p,width);h(p+2,height);pixels[i].forEach((v,j)=>h(p+4+2*j,v));
    }
    h(0x41c,0x6bad); // not in either bitmap
    return b;
}
for(const shift of [0,0x40]){
    const b=fixture(shift),plans=m.collect(b);
    assert.equal(plans.images.length,2);
    assert.equal(plans.owners.size,3);
    assert.equal(plans.owners.get(ROM+shift+0x10b).aliasReg,undefined);
    assert.equal(plans.owners.get(ROM+shift+0x117).aliasReg,7);
    assert.equal(plans.owners.get(ROM+shift+0x12b).aliasReg,7);
    assert.deepEqual(plans.images.map(x=>x.colors),pixels);
    assert.deepEqual([...plans.sites.values()].map(x=>x.role),["width","height","word","tailIndexed","tail"]);
    // The alternate caller's image may touch a *different* recognized
    // caller's literal but cannot read its two halfwords as RGB colors.
    for(const [width,count] of [[4,3],[6,1]]){
        const mixed=Buffer.from(b);
        mixed.writeUInt16LE(width,0x134+shift);
        mixed.writeUInt16LE(1,0x136+shift);
        mixed.writeUInt32LE(ROM+0x134+shift,0x144+shift);
        assert.equal(m.collect(mixed).owners.size,count,"bitmap versus another caller's literal");
    }
    for(const [p,v,expected] of [[0x20c,0x8843,0],[0x106,0xf100,2],[0x404,0x8400,2],
        [0x104,0x4800,2],[0x400,241,2],[0x10a,0x4e0e,1],[0x10e,0x1c30,1],[0x110,0xe000,1],
        [0x118,0x6018,2],[0x11c,0xd001,2],[0x11e,0xe000,2],[0x120,0x1c30,2]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(v,p+shift);
        assert.equal(m.collect(bad).owners.size,expected);
    }
}
if(process.argv[2])fs.writeFileSync(process.argv[2],fixture(0));
console.log("PASS Mode 3 normalized operands, relocation, two proven callers and malformed resources");
