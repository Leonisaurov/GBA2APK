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
    const literal=(at,r,value,i,extra=0)=>{
        const pool=p+0x100+4*i+extra;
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
    const gridTable=0x3400,gridSwitch=p-18;
    literal(p-68,3,ROM+gridTable,8);h(p-66,0x9309);
    [0x2c04,0xd807,0x9b09,0x00a4,0x591b,0x469f].forEach((x,i)=>h(gridSwitch-8+2*i,x));
    w(gridTable,ROM+p-6);
    for(let i=0;i<4;i++){
        const q=p+0x210+4*i;
        w(gridTable+4+4*i,ROM+q);
        h(q,0x9902+i);h(q+2,0xe000|(((p-4-q-6)>>1)&2047));
    }
    // A distinct local eight-way switch routes to four connected-tile
    // arms, including one map that is recovered from a stack slot.
    const sw=p+52,table=0x3200,map=0x3100,tail=p+0xf0;
    const targets=[tail-18,tail-18,p+0x178,p+0x178,p+0x180,p+0x198,p+0x1b0,p+0x1c8];
    literal(p-64,3,ROM+table,6);h(p-62,0x9300);
    literal(p-54,3,ROM+map,7);h(p-50,0x9307);
    [0x3a07,0x2a07,0xd810,0x9800,0x0091,0x5841,0x468f].forEach((x,i)=>h(sw-10+2*i,x));
    targets.forEach((addr,i)=>w(table+4*i,ROM+addr));
    const pointerTable=0x2900,pointerData=0x6800;
    literal(p-60,3,ROM+pointerTable,9);h(p-56,0x9306);
    const ptrArm=targets[0],pd=(v-ptrArm-18)>>1;
    [0x00d2,0x9b06,0x444a,0x0092,0x58d1,0x0020,0x2220].forEach((x,i)=>h(ptrArm+2*i,x));
    h(ptrArm+14,0xf000|((pd>>11)&2047));h(ptrArm+16,0xf800|(pd&2047));
    h(tail+60,0x44e1);h(tail+66,0x464b);h(tail+68,0x2b07);h(tail+70,0xd19f);
    for(let i=0;i<16;i++)w(pointerTable+4*i,ROM+pointerData+32*((i*7)&15));
    for(let i=0;i<512;i++)b[pointerData+i]=(1+i*5)&255;
    h(targets[2],0x2002);
    h(tail,0x3420);h(tail+2,0x3502);
    [3,1,4,5,0,6,7,2].forEach((x,i)=>h(map+2*i,x));
    for(let i=0;i<4;i++){
        const a=targets[4+i],atlas=0x6000+i*0x200;
        if(i===0)h(a,0x9a07);else literal(a,2,ROM+map,i*2,0x250);
        literal(a+8,3,ROM+atlas,i*2+1,0x250);
        [0x091b,0x005b,0x5a99].forEach((x,j)=>h(a+2+j*2,x));
        [0x0149,0x2220,0x0020,0x18c9].forEach((x,j)=>h(a+10+j*2,x));
        const d=(v-a-22)>>1;h(a+18,0xf000|((d>>11)&2047));h(a+20,0xf800|(d&2047));
        h(a+22,0xe000|(((tail-a-26)>>1)&2047));
        for(let j=0;j<256;j++)b[atlas+j]=(i*31+j*7)&255;
    }
    mutator?.(b,h,w);
    return vramTileUploads(b,[{source:ROM+source,dest:arm,bytes:COPY.length*4,
        instructions:COPY.map((_,i)=>({offset:4*i,thumb:false,width:4}))}]);
}
const result=fixture();
assert.equal(result.gridPlans.length,5);
assert.deepEqual(result.gridPlans.map(p=>p.slot),[1,2,3,4,5]);
assert.equal(result.gridPlans[0].source,ROM+base+4*stride);
assert.equal(result.gridPlans[0].count,5);
assert(result.gridSites.has(arm+72));
assert.equal(result.gridPlans[0].bytes[0],17);
assert.equal(fixture((b,h)=>h(p+30,0x6800)).gridPlans.length,0,"requires halfword consumer");
assert.equal(fixture((b,h)=>h(base+2,0)).gridPlans.length,0,"requires every matching sibling");
assert.equal(fixture((b,h)=>{h(base+2,0);h(base+30,0x31)}).gridPlans.length,0,"rejects disconnected geometry");
assert.equal(fixture((b,h,w)=>w(v+8,arm+52)).gridPlans.length,0,"requires proven ARM veneer");
assert.equal(fixture((b,h)=>h(p+0x210,0x9901)).gridPlans.length,1,"refuse incomplete alternate slot proof");
assert.equal(result.edgePlans.length,4);
assert.equal(result.edgePlans[0].indices.length,8);
assert.equal(fixture((b,h)=>h(0x3100,10)).edgePlans.length,0,"unclosed index permutation");
assert.equal(fixture((b,h)=>h(p+0x180+12,0x2210)).edgePlans.length,3,"non-32-byte arm rejected");
assert.equal(result.pointerPlans.length,1);
assert.equal(result.pointerPlans[0].ptrs.length,16);
assert.equal(fixture((b,h,w)=>w(0x2900,ROM+0x6801)).pointerPlans.length,0,"rejects non-tile pointer");
if(process.argv[2])emit(process.argv[2],result.dispatches,result.gridPlans,result.edgePlans,result.pointerPlans);
console.log("PASS relocated indexed halfword grids, exact row bytes, and rejected lookalikes");
