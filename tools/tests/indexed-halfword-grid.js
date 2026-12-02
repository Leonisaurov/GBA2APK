"use strict";
const assert=require("node:assert/strict");
const {vramTileUploads,emit}=require("../vram-tile-uploads");
const COPY=require("../bounded-scalar-fields").armReferenceCopyBody();
const ROM=0x08000000,arm=0x03000300,source=0x5000,p=0x9000,v=p+0x80,base=0x1400,stride=160;
function fixture(mutator){
    const b=Buffer.alloc(0x10000);
    const h=(at,x)=>b.writeUInt16LE(x,at);
    const w=(at,x)=>b.writeUInt32LE(x>>>0,at);
    COPY.forEach((x,i)=>w(source+4*i,x));
    const literal=(at,r,value,i)=>{
        const pool=p+0x100+4*i;
        h(at,0x4800|r<<8|((pool-((at+4)&~3))/4));w(pool,value);
    };
    for(const [i,off] of [-102,-94,-88,-82].entries()){
        literal(p+off,3,ROM+base+i*stride,i);
        const a=p+off+(i===0?4:2);
        h(a,0x18e3);h(a+2,0x9302+i);
    }
    literal(p-58,5,ROM+base+4*stride,4);
    for(const [off,x] of [[-100,0x0164],[-52,0x1965],[-48,0x9501],[-6,0x9901],[-4,0x4640],[-2,0x2220]])
        h(p+off,x);
    [0x2500,0x4483,0x465f,0x46ab,0x465b,0x003c,0x005d,0x4445,0x3c80,0x882b,0x2b00]
        .forEach((x,i)=>h(p+12+i*2,x));
    const branch=v-p-4;
    h(p,0xf000|(branch>>>12));h(p+2,0xf800|((branch>>>1)&2047));
    w(v,0xe7fd4778);w(v+4,0xe51ff004);w(v+8,arm+56);
    for(let table=0;table<5;table++)for(let row=0;row<stride/32;row++)
        [0,1,5,9].forEach((cell,i)=>h(base+table*stride+row*32+2*cell,1+16*(1+i+row)));
    mutator?.(b,h,w);
    return vramTileUploads(b,[{source:ROM+source,dest:arm,bytes:COPY.length*4,
        instructions:COPY.map((_,i)=>({offset:4*i,thumb:false,width:4}))}]);
}
const result=fixture();
assert.equal(result.gridPlans.length,1);
assert.equal(result.gridPlans[0].source,ROM+base+4*stride);
assert.equal(result.gridPlans[0].count,5);
assert(result.gridSites.has(arm+72));
assert.equal(result.gridPlans[0].bytes[0],17);
assert.equal(fixture((b,h)=>h(p+30,0x6800)).gridPlans.length,0,"requires halfword consumer");
assert.equal(fixture((b,h)=>h(base+2,0)).gridPlans.length,0,"requires every matching sibling");
assert.equal(fixture((b,h)=>{h(base+2,0);h(base+30,0x31)}).gridPlans.length,0,"rejects disconnected geometry");
assert.equal(fixture((b,h,w)=>w(v+8,arm+52)).gridPlans.length,0,"requires proven ARM veneer");
if(process.argv[2])emit(process.argv[2],result.dispatches,result.gridPlans);
console.log("PASS relocated indexed halfword grids, exact row bytes, and rejected lookalikes");
