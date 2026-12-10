"use strict";
const fs=require("node:fs");
const {slices,proof}=require("./queue-copy-proof.js");
const ROM=0x08000000,n=212;
function fixture(shift){
const p=0x140+shift,entry=0x260+shift,pool=0x174+shift,source=0x6b4-shift,dst=0x020000e0+shift;
const budget=1536+shift;

    const b=Buffer.alloc(2048),h=(at,v)=>b.writeUInt16LE(v,at),w=(at,v)=>b.writeUInt32LE(v>>>0,at);
    w(0,0xea00002e);b[0xb2]=0x96;
    [0xe3a00010,0xe129f000,0xe59fd004,0xe59f3004,0xe12fff13,0x03007f00,(ROM+p)|1]
        .forEach((v,i)=>w(0xc0+i*4,v));
    const lit=(at,r,slot)=>h(at,0x4800|(r<<8)|((slot-((at+4)&~3))/4));
    lit(p,1,pool);lit(p+2,0,pool+4);h(p+4,0x4288);h(p+6,0xd203);h(p+8,0x1a0a);lit(p+10,1,pool+8);
    const bl=entry-p-16;h(p+12,0xf000|((bl>>12)&2047));h(p+14,0xf800|((bl>>1)&2047));h(p+16,0xe7fe);
    w(pool,dst+n);w(pool+4,dst);w(pool+8,ROM+source);
    for(const [off,ops] of slices)ops.forEach((v,i)=>h(entry+off+2*i,v));
    w(source+208,budget);
    return b;
}
if(require.main===module)fs.writeFileSync(process.argv[2],fixture(Number(process.argv[3]??0)));
module.exports={fixture};
