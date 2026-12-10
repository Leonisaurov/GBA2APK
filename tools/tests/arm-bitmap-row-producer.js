"use strict";
const assert=require("node:assert/strict"),{inspect}=require("../experiments/arm-bitmap-row-producer"),
    ROM=0x08000000;
for(const [p,base,fill,lastOp,last] of [[0x200,0x03000000,0x120c,0xe3e05902,32767],[0x318,0x03000500,0x2221,0xe3e05cff,255]]){
    const b=Buffer.alloc(0x700),pool=p+136,bank={src:ROM+p-8,dst:base,end:base+160},
          put=(a,words)=>words.forEach((w,i)=>b.writeUInt32LE(w>>>0,a+4*i)),
          l=(a,r,k)=>0xe59f0000|r<<12|(k-a-8);
    put(p,[0xe3a01301,0xe3a0c000,0xe3a03c01,0xe92d4030,0xe3a02406,0xe1c132b0,0xe1a0300c,
        l(p+28,14,pool),l(p+32,0,pool+4),0xe1c1e0b0,0xe1c1c2b2,0xe1c1c2b4,0xe1c1c2b6,0xe24ddf79,
        0xe2833001,0xe35300ef,0xe0c200b2,0x1afffffb,0xe3a01301,lastOp,0xe3a0e405,0xe3a03000,
        l(p+88,4,pool+8),0xe1d110b6,0xe28dcf77,0xe1c45dbe,0xe1ce00b0]);
    put(pool,[0x403,fill,0x06000100]);
    assert.deepEqual(inspect(b,p,[bank]),{source:ROM+p,installed:base+8,
        layout:"mode3-row",width:240,runs:[{count:239,bgr555:fill},{count:1,bgr555:last}],backdrop:fill});
    for(const [at,v] of [[p+24,0xe1a0300d],[p+48,0xe1c132b6],[p+60,0xe35300ee],[p+64,0xe4820002],
        [p+68,0x1afffffc],[p+76,0xe3e05000],[p+100,0xe1c45dbf],[p+104,0xe1ce50b0],
        [pool,0x404],[pool+4,0x8000],[pool+8,0x06000102]]){
        const invalid=Buffer.from(b);invalid.writeUInt32LE(v>>>0,at);assert.equal(inspect(invalid,p,[bank]),null);
    }
    assert.equal(inspect(b,p,[]),null);
    assert.equal(inspect(b,p,[{...bank,end:base+144}]),null);
}
console.log("PASS two “solid + trailing pixel” generated BGR555 rows; refuse wrong mode, bounds, backdrop or ARM bank");
