"use strict";
const assert=require("node:assert/strict"),{inspect}=require("../local-thumb-dispatch");
for(const z of [0,0x500]){
    const ROM=0x08000000,r=Buffer.alloc(0x2600),p=0x310+z,c=p-16,table=p+12,end=table+4*9,fall=end+0x40,
        rd=z?3:0,base=z?2:1,indexBase=z?4:0,
        h=(a,v)=>r.writeUInt16LE(v,a),w=(a,v)=>r.writeUInt32LE(v>>>0,a),
        lit=(a,rd,pool)=>h(a,0x4800|rd<<8|((pool-((a+4)&~3))>>2));
    lit(c,indexBase,p+4);h(c+2,0x7800|23<<6|indexBase<<3|rd);h(c+4,0x3800|rd<<8|1);
    h(c+6,0x2800|rd<<8|8);h(c+8,0xd800|((fall-(c+12))>>1));
    h(c+10,0x0080|rd<<3|rd);lit(c+12,base,p+8);
    h(c+14,0x1800|base<<6|rd<<3|rd);h(p,0x6800|rd<<3|rd);h(p+2,0x4687|rd<<3);
    w(p+4,0x02000040+z);w(p+8,ROM+table);
    const targets=Array.from({length:9},(_,i)=>ROM+end+4*i);
    targets.forEach((a,i)=>{w(table+4*i,a);h(a-ROM,0x2000+i);h(a-ROM+2,0x4770);});
    h(fall,0x4770);
    const got=inspect(r,p);
    assert.ok(got);assert.equal(got.rd,rd);assert.equal(got.table,ROM+table);assert.deepEqual(got.targets,targets);
    assert.equal(got.fallback,ROM+fall);
    for(const [off,code] of [[c+4,0x4040],[c+8,0xdc01],[c+2,0x8800|indexBase<<3|rd],[p+2,0x4700|rd<<3]]){
        const copy=Buffer.from(r);copy.writeUInt16LE(code,off);assert.equal(inspect(copy,p),null);
    }
    for(const address of [0x0203ffff,0x03007fff,0x08200000]){
        const copy=Buffer.from(r);copy.writeUInt32LE(address,p+4);assert.equal(inspect(copy,p),null);
    }
}
console.log("WRAM enum Thumb switch: 2 register layouts, 9 targets, original default and invalid source denials");
