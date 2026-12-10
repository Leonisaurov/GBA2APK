"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),out=process.argv[2],ROM=0x08000000;
const {closedPlans}=require("../crt-resource-audit");
for(const [id,start,source,base,slot,c,r,k] of [
    [0,0x240,0x1200,0x03000100,4,0x500,3,2],[1,0x2b0,0x1480,0x020011c0,20,0x5a0,5,6],
]){
    const b=fs.readFileSync(`${out}/mixed-${id}.gba`),pool=c+64,stack=4+2*id;
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|((q-((p+4)&~3))>>2));w(q,v);};
    w(start+44,0xe59f2008);w(start+48,0xe12fff12);w(start+60,ROM+c+1);
    lit(c,r,pool,base+slot);h(c+2,0x9000|r<<8|stack);
    lit(c+4,4,pool+4,0x66621557);h(c+6,0x9400|(stack+1));
    h(c+8,0x9800|r<<8|stack);h(c+10,0x6800|r<<3|r);
    h(c+12,0x2800|r<<8);h(c+14,0xd005);
    lit(c+16,k,pool+8,id?0x220:0x30);h(c+18,0x2020);
    h(c+20,0x5800|k<<6|r<<3|7);h(c+22,0xe7fe);
    h(c+28,0x2700|(0x72+id));h(c+30,0xe7fe);
    const typed=x=>closedPlans(x,true)[0]?.rows[0]?.bank?.nullableOffsets??[];
    assert.deepEqual(typed(b),[slot]);
    const edits=[
        x=>x.writeUInt32LE(1,source+slot), x=>x.writeUInt32LE(base+0x20,pool),
        x=>x.writeUInt32LE(base+0x40,pool), x=>x.writeUInt16LE(0x6840|r<<3|r,c+10),
        x=>x.writeUInt16LE(0xd105,c+14), x=>x.writeUInt16LE(0x9400|stack,c+6),
        x=>x.writeUInt16LE(0xb081,c+6),x=>x.writeUInt16LE(0xe000,c+6),x=>x.writeUInt32LE(2,pool+8),
    ];
    for(const edit of edits){const x=Buffer.from(b);edit(x);assert.deepEqual(typed(x),[]);}
    fs.writeFileSync(`${out}/nullable-${id}.gba`,b);
    fs.writeFileSync(`${out}/nullable-${id}.expect`,[base,slot,0x72+id].join(" ")+"\n");
}
console.log("PASS nullable slots in IWRAM/EWRAM and 18 negative proofs");
