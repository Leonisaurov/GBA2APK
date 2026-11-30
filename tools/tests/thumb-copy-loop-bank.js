"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const arm=require("../dma-arm-bank"),thumb=require("../thumb-copy-loop-bank");
const [dir]=process.argv.slice(2),ROM=0x08000000,IWRAM=0x03000000;
for(const [id,caller,init,base,bias1,bias2,bias3] of [
    [0,0x280,0x380,0x900,0x74,0x20,0x0c],[1,0x2a0,0x410,0x960,0xa0,0x28,0x10]]){
    const b=Buffer.alloc(0xe00),prefix=`${dir}/dma-arm-${id}`;
    fs.readFileSync(prefix+".gba").copy(b);
    const old=fs.readFileSync(prefix+".expect","utf8").trim().split(" ").map(Number);
    const [,, ,oldAnchor,msg,cmd,mark,oldPointer]=old;
    const w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const ops=(p,arr)=>arr.forEach((word,i)=>h(p+2*i,word));
    const lit=(p,reg,at,v)=>{h(p,0x4800|(reg<<8)|((at-((p+4)&~3))/4));w(at,v);};
    const bl=(p,to)=>{const dx=to-p-4;h(p,0xf000|((dx>>12)&2047));h(p+2,0xf800|((dx>>1)&2047));};
    const branch=(p,to)=>h(p,0xe000|(((to-p-4)>>1)&2047));
    const root=IWRAM+0x1800+id*0x900,tbl=IWRAM+0x100+id*0x400,tbl2=tbl+32;
    const rootSlot=tbl+0xc0,tempSlot=tbl+0xc4,targetSlot=tbl+0xc8;
    const dest=root+bias1+bias2+bias3,ptrFrom=tbl+0xd0,ptrTo=tbl+0xd4;
    const from=IWRAM+0x5900+id*0x400,to=from+64,n=7+id;
    const p=init+0xd4,prov=init+0x48,q=init+0x64,ex=0xa00+id*0x80;
    branch(init+0xe,prov);
    lit(prov,0,init+0x150,rootSlot);h(prov+2,0x6004);lit(prov+4,1,init+0x154,tempSlot);
    ops(prov+6,[0x1c20,0x3000|bias1,0x6008,0,0x3000|bias2,0x6008]);
    lit(prov+12,1,init+0x158,targetSlot);branch(prov+18,q);
    lit(init+8,2,init+0x130,tbl2);lit(init+10,3,init+0x134,root);
    lit(q,1,init+0x138,tbl);lit(q+52,0,init+0x13c,oldPointer);lit(q+58,4,init+0x140,tbl);
    branch(init+0xae,p);
    ops(p,[0,0x2502,0x426d,0x400d,0,0x6810,0x1c04,0x3400|bias3,0,0x1a40,0x03c0,0x0c03,
        0x1e58,0x0400,0x0c03,0,0x4283,0xd009,0x1c06,0x8828,0x8020,0x3502,0x3402,0x1e58,
        0x0400,0x0c03,0x42b3,0xd1f6,0x6811,0x1c08,0x3009,0x6048,0x2000,0xbcf0,0xbc02,0x4708]);
    lit(p,1,init+0x15c,ROM+base+1);lit(p+8,2,init+0x160,targetSlot);
    lit(p+16,0,init+0x164,ROM+base+49);lit(p+30,0,init+0x168,0xffff);
    ops(base,[0xb570,0x1c05,0x1c0e,0x682b,0x6831,0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c04,
        0x7818,0x7008,0x3301,0x3101,0x3a01,0x42a2,0xd1f8,0x602b,0x6031,0xbc70,0xbc01,0x4700,0x0000]);
    branch(caller+22,ex);
    lit(ex,0,ex+0x18,ptrFrom);lit(ex+2,1,ex+0x1c,ptrTo);h(ex+4,0x2200|n);
    lit(ex+6,3,ex+0x20,dest|1);bl(ex+8,ex+16);ops(ex+12,[0x2774,0xe7fe,0x4718]);
    const a=arm.prepare(b);
    assert.equal(a.plans.length,1);
    const result=thumb.prepare(b,a);
    assert.equal(result.plans.length,1);assert.equal(result.plans[0].dest,dest);
    assert.equal(result.plans[0].instructions.length,23);
    for(const m of [
        x=>x.writeUInt16LE(0x8060,p+40),x=>x.writeUInt16LE(0x3504,p+42),
        x=>x.writeUInt32LE(ROM+base+47,init+0x164),x=>x.writeUInt32LE(root+1,caller+0x30),
        x=>x.writeUInt32LE(tempSlot,init+0x160),x=>x.writeUInt32LE(65534,init+0x168),
        x=>x.writeUInt16LE(0x4708,base+44),x=>x.writeUInt16LE(0x47f0,base+46)]){
        const bad=Buffer.from(b);m(bad);assert.equal(thumb.prepare(bad,arm.prepare(bad)).plans.length,0);
    }
    fs.writeFileSync(`${dir}/thumb-loop-${id}.gba`,b);
    fs.writeFileSync(`${dir}/thumb-loop-${id}.expect`,[dest,oldAnchor,msg,cmd,mark,oldPointer,
        ptrFrom,ptrTo,from,to,n,targetSlot,ROM+base,bias3,ROM+p+56].join(" ")+"\n");
}
console.log("PASS two ROM-to-IWRAM Thumb copy loops and 16 rejecting mutations");
