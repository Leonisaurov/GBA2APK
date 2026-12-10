"use strict";
const assert=require("node:assert/strict");
const {proveArmStartupBanks}=require("../../tools/crt-resource-audit");
const BASE=0x08000000, OUT=0x03001100, PORT=0x040000d4, BODY=0x620;
function fixture(thumb,halfwords,srcDown,dstDown,dstEdge=OUT){
    const rom=Buffer.alloc(0x800),write=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const width=halfwords?2:4, count=16/width,delta=16-width;
    write(0,0xea00007e);rom[0xb2]=0x96;
    const control=(0x80000000|(halfwords?0:0x04000000)|(srcDown?0x00800000:0)|(dstDown?0x00200000:0)|count)>>>0;
    const src=BASE+BODY+(srcDown?delta:0),dst=dstEdge+(dstDown?delta:0);
    [PORT,src,dst,control,dstEdge+Number(thumb)].forEach((x,i)=>write(0x240+4*i,x));
    for(let i=0;i<4;i++)write(0x200+4*i,0xe59f0038|(4+i)<<12);
    write(0x210,0xe88400e0); // STMIA R4,{R5,R6,R7}: SAD, DAD, count/control
    write(0x214,0xe59fc034);write(0x218,0xe1a0e00f);write(0x21c,0xe12fff1c);write(0x220,0xeafffffe);
    if(thumb){
        rom.writeUInt16LE(0x2639,BODY);rom.writeUInt16LE(0x4770,BODY+2);
    }else{
        write(BODY,0xe3a06039);write(BODY+4,0xe12fff1e);
    }
    for(let i=8;i<16;i++)rom[BODY+i]=0x70+i;
    return {rom,src,dst,count,width,srcDown,dstDown};
}
// Address-ordered reference, limited to non-overlapping original cartridge and IWRAM.
function payload({rom,src,dst,count,width,srcDown,dstDown}){
    const result=Buffer.alloc(count*width),lo=dst-(dstDown?(count-1)*width:0);
    for(let i=0;i<count;i++){
        const from=src-BASE+i*width*(srcDown?-1:1),to=dst-lo+i*width*(dstDown?-1:1);
        rom.copy(result,to,from,from+width);
    }
    return result;
}
const prove=x=>proveArmStartupBanks(x.rom).filter(p=>p.dma);
for(const [thumb,halfwords] of [[false,false],[true,true]]){
    const normal=fixture(thumb,halfwords,false,false),both=fixture(thumb,halfwords,true,true);
    const plans=prove(normal);
    assert.equal(plans.length,1);
    assert.deepEqual(plans[0].entryPoints,[OUT+Number(thumb)]);
    assert.deepEqual(payload(both),payload(normal));
    assert.equal(prove(both).length,0);
    for(const [sd,dd] of [[false,true],[true,false]]){
        const single=fixture(thumb,halfwords,sd,dd);
        assert.notDeepEqual(payload(single),payload(normal));
        assert.equal(prove(single).length,0);
    }
    assert.equal(prove(fixture(thumb,halfwords,true,true,0x03007ff4)).length,0);
}
console.log("PASS DMA3 normalized byte placement; 2 increment controls, 2 paired-decrement gaps, 4 one-sided negatives, 2 boundary refusals");
