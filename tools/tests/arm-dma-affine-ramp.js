"use strict";
const assert=require("node:assert/strict"),{inspect}=require("../experiments/arm-dma-affine-ramp"),
    ROM=0x08000000;
for(const [p,dst,frame,top,count,step,stepImm] of [
    [0x200,0x04000028,0xf79,0xf77,240,256,0xc01],
    [0x3a0,0x04000038,100,92,48,17,17]
]){
    const b=Buffer.alloc(0x900),pool=p+104,bank={src:ROM+p-64,dst:0x03000300+(p&0x100),end:0x030003b0+(p&0x100)},
        ctl=(0xa0400000|count)>>>0,put=(a,words)=>words.forEach((w,i)=>b.writeUInt32LE(w>>>0,a+4*i));
    put(p-56,[0xe24dd000|frame]);
    put(p-24,[0xe3a03000,0xe59f406c,0xe1d110b6,0xe28dc000|top,0xe1c45dbe,0xe1ce00b0]);
    put(p,[0xe24d2002,0xe28cc002,0xe1e230b2,0xe2833000|stepImm,0xe1a03803,0xe152000c,0xe1a03823,0x1afffff9,
           0xe3a02301,0xe59fc000|(pool-p-44),0xe59f0000|(pool-p-44),0xe1d230b6,0xe1510003,0x0afffffc,0xe1d210b6,
           0xe582d0b0,0xe582c0b4,0xe58200b8,0xe59230b8,0xe3530000,0xaafffff5,0xeafffffb]);
    put(pool,[dst,ctl]);
    const expected={source:ROM+p,installed:bank.dst+64,count,step,destination:dst,dmaControl:ctl};
    assert.deepEqual(inspect(b,p,[bank]),expected);
    for(const [at,op] of [[p+8,0xe1e230b4],[p+12,0xe2833000],[p+28,0x1afffff8],[p+60,0xe58200b0],
        [pool,dst+2],[pool+4,ctl^0x04000000],[pool+4,ctl^0x00400000],[pool+4,ctl^0x10000000],[pool+4,ctl+1]]){
        const bad=Buffer.from(b);bad.writeUInt32LE(op>>>0,at);assert.equal(inspect(bad,p,[bank]),null);
    }
    assert.equal(inspect(b,p,[]),null);
    assert.equal(inspect(b,p,[bank,{...bank,dst:bank.dst+0x1000,end:bank.end+0x1000}]),null);
    assert.equal(inspect(b,p,[{...bank,end:bank.end-8}]),null);
}
console.log("PASS two relocated stack-generated BG affine DMA ramps; no permission for another width, MMIO lane, timing or owner");
