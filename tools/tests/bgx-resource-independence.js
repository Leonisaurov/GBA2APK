"use strict";
const assert=require("node:assert/strict"), row=require("../experiments/arm-bitmap-row-producer").inspect,
      ramp=require("../experiments/arm-dma-affine-ramp").inspect, ROM=0x08000000;
const b=Buffer.alloc(0x600),p=0x224,d=p+108,pool=p+204,
      bank={src:ROM+p-4,dst:0x03000200,end:0x030002ec},
      put=(a,words)=>words.forEach((w,i)=>b.writeUInt32LE(w>>>0,a+4*i)),
      lit=(a,r,k)=>0xe59f0000|r<<12|(k-a-8);
// Composite scenario is synthetic; neither title bytes nor a frame oracle.
put(p,[0xe3a01301,0xe3a0c000,0xe3a03c01,0xe92d4030,0xe3a02406,0xe1c132b0,0xe1a0300c,
    lit(p+28,14,pool),lit(p+32,0,pool+4),0xe1c1e0b0,0xe1c1c2b2,0xe1c1c2b4,0xe1c1c2b6,0xe24dd064,
    0xe2833001,0xe35300ef,0xe0c200b2,0x1afffffb,0xe3a01301,0xe3e05cff,0xe3a0e405,0xe3a03000,
    lit(p+88,4,pool+8),0xe1d110b6,0xe28dc05c,0xe1c45dbe,0xe1ce00b0]);
put(d,[0xe24d2002,0xe28cc002,0xe1e230b2,0xe2833011,0xe1a03803,0xe152000c,0xe1a03823,0x1afffff9,
    0xe3a02301,lit(d+36,12,pool+12),lit(d+40,0,pool+16),0xe1d230b6,0xe1510003,0x0afffffc,0xe1d210b6,
    0xe582d0b0,0xe582c0b4,0xe58200b8,0xe59230b8,0xe3530000,0xaafffff5,0xeafffffb]);
put(pool,[0x403,0x1234,0x06000100,0x04000028,0xa0400030]);
const evidence=(image,owners=[bank])=>[row(image,p,owners),ramp(image,d,owners)];
const [a,c]=evidence(b);
assert.equal(a?.width,240);
assert.equal(c?.count,48);
assert.equal(c?.step,17);
assert.notEqual(a.width,c.count); // Separate dimensions, no inferred framebuffer sample count.
const badMode=Buffer.from(b);badMode.writeUInt32LE(0x404,pool);
assert.deepEqual(evidence(badMode),[null,c]);
const badTransfer=Buffer.from(b);badTransfer.writeUInt32LE(0xa4400030,pool+16);
assert.deepEqual(evidence(badTransfer),[a,null]);
assert.deepEqual(evidence(b,[]),[null,null]);
console.log("PASS independent static row and DMA claims in one installed ARM owner; no pixel comparison");
