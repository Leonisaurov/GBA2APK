"use strict";
const m=require("../mode3-bitmap-copies"),assert=require("node:assert/strict"),fs=require("node:fs");
const ROM=0x08000000;
function fixture(shift){
    const b=Buffer.alloc(0x1000),h=(p,v)=>b.writeUInt16LE(v,p+shift),w=(p,v)=>b.writeUInt32LE(v>>>0,p+shift);
    b.writeUInt32LE((0xea000000|((0xc0+shift-8)>>2))>>>0,0);b[0xb2]=0x96;
    w(0xc0,0xe59fd008);w(0xc4,0xe59f0008);w(0xc8,0xe12fff10);
    w(0xd0,0x03007f00);w(0xd4,ROM+0x201+shift);
    m.blitterShape().forEach((v,i)=>h(0x200+2*i,v));
    m.digitShape().forEach((v,i)=>h(0x400+2*i,v));
    h(0x400,0x4b13);w(0x450,ROM+0x600+shift);
    const p=0x422,imm=(0x200-p-4)>>1;
    h(p,0xf000|((imm>>11)&2047));h(p+2,0xf800|(imm&2047));
    for(let digit=0;digit<11;digit++){
        const at=0x600+180*digit;h(at,8);h(at+2,11);
        for(let i=0;i<88;i++)h(at+4+2*i,0x100*(digit+1)+i);
    }
    return b;
}
for(const shift of [0,0x40]){
    const b=fixture(shift),r=m.collect(b);
    assert.deepEqual(r.digitAtlases.map(x=>[x.base,x.stride,x.count]),[[ROM+0x600+shift,180,10]]);
    assert.equal(r.images.length,10,"even a same-geometry neighboring image is not a decimal digit");
    for(const [p,v] of [[0x402,0x880f],[0x412,0x23b0],[0x422,0xe000],[0x600+180*9,9],[0x606,0x8000]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(v,p+shift);
        assert.equal(m.collect(bad).digitAtlases.length,0);
    }
}
if(process.argv[2])fs.writeFileSync(process.argv[2],fixture(0));
console.log("PASS decimal call rebase, exact geometry, ten records and excluded matching neighbor");
